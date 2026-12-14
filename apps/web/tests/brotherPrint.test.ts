import assert from 'node:assert/strict';
import test from 'node:test';
import {
  type BrotherUsbDevice,
  brotherRaster,
  checkBrotherStatus,
  encodeBrotherStrip,
  sendBrotherStrips,
} from '../src/lib/brotherPrint';

function status(type = 0, error = 0, width = 62) {
  const bytes = new Uint8Array(32);
  bytes[0] = 0x80;
  bytes[1] = 0x20;
  bytes[8] = error;
  bytes[10] = width;
  bytes[11] = 0x0a;
  bytes[18] = type;
  return bytes;
}
function fakeDevice(responses: Uint8Array[], failWrite = false) {
  const writes: Uint8Array[] = [];
  let closed = 0;
  const device: BrotherUsbDevice = {
    configuration: {
      interfaces: [
        {
          interfaceNumber: 0,
          alternate: {
            endpoints: [
              { endpointNumber: 1, direction: 'out', type: 'bulk', packetSize: 64 },
              { endpointNumber: 2, direction: 'in', type: 'bulk', packetSize: 64 },
            ],
          },
        },
      ],
    },
    async open() {},
    async selectConfiguration() {},
    async claimInterface() {},
    async clearHalt() {},
    async close() {
      closed++;
    },
    async transferOut(_ep, data) {
      writes.push(data);
      return { status: failWrite ? 'stall' : 'ok', bytesWritten: data.length };
    },
    async transferIn(_ep, length) {
      assert.equal(length, 64);
      const bytes = responses.shift();
      if (!bytes) throw new Error('device disconnected');
      return { status: 'ok', data: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
    },
  };
  return { device, writes, closed: () => closed };
}
test('requires a healthy printer with a white continuous 62 mm roll', () => {
  assert.equal(checkBrotherStatus(status()), 0);
  assert.throws(() => checkBrotherStatus(status(2, 1)), /Aucun rouleau/);
  assert.throws(() => checkBrotherStatus(status(0, 0, 29)), /62 mm/);
  const dieCut = status();
  dieCut[11] = 0x0b;
  dieCut[17] = 29;
  assert.throws(() => checkBrotherStatus(dieCut), /62 mm/);
  assert.throws(() => checkBrotherStatus(new Uint8Array(32)), /non reconnue/);
});
test('keeps 300 dpi physical dimensions and encodes a compressed QL job', () => {
  const { width, height, margin, pageHeight } = brotherRaster;
  assert.equal(height + margin * 2, pageHeight);
  const data = new Uint8Array(width * height * 4).fill(255);
  const bytes = encodeBrotherStrip({ width, height, data });
  assert.equal(bytes.at(-1), 0x1a); // final print and feed command
  assert.ok(Buffer.from(bytes).includes(Buffer.from([0x1b, 0x69, 0x64, 35, 0])));
  assert.ok(Buffer.from(bytes).includes(Buffer.from([0x4d, 2]))); // PackBits
  assert.throws(() => encodeBrotherStrip({ width: 732, height, data }), /Dimensions/);
});
test('waits for physical completion of each strip and closes USB', async () => {
  const fake = fakeDevice([status(), status(6), status(1), status(1)]);
  const progress: number[] = [];
  await sendBrotherStrips(
    fake.device,
    [new Uint8Array([5]), new Uint8Array([6])],
    (n) => progress.push(n),
    () => {},
  );
  assert.deepEqual(progress, [1, 2]);
  assert.equal(fake.closed(), 1);
  assert.deepEqual(
    fake.writes.slice(-2).map((bytes) => [...bytes]),
    [[5], [6]],
  );
});
test('a roll error prevents any print data from being sent', async () => {
  const fake = fakeDevice([status(0, 0, 29)]);
  let sending = false;
  await assert.rejects(
    sendBrotherStrips(
      fake.device,
      [new Uint8Array([5])],
      () => {},
      () => {
        sending = true;
      },
    ),
    /62 mm/,
  );
  assert.equal(sending, false);
  assert.equal(fake.writes.length, 3); // init + status only
  assert.equal(fake.closed(), 1);
});
test('disconnect after first strip stops the batch without retrying', async () => {
  const fake = fakeDevice([status(), status(1)]);
  const progress: number[] = [];
  await assert.rejects(
    sendBrotherStrips(
      fake.device,
      [new Uint8Array([5]), new Uint8Array([6]), new Uint8Array([7])],
      (n) => progress.push(n),
      () => {},
    ),
    /disconnected/,
  );
  assert.deepEqual(progress, [1]);
  assert.equal(
    fake.writes.some((bytes) => bytes.length === 1 && bytes[0] === 7),
    false,
  );
  assert.equal(fake.closed(), 1);
});
test('a stalled transfer fails and closes the device', async () => {
  const fake = fakeDevice([], true);
  await assert.rejects(
    sendBrotherStrips(
      fake.device,
      [new Uint8Array([5])],
      () => {},
      () => {},
    ),
    /interrompu/,
  );
  assert.equal(fake.closed(), 1);
});

test('accepts empty packets and fragmented status frames without resending labels', async () => {
  const ready = status();
  const complete = status(1);
  const fake = fakeDevice([
    new Uint8Array(0),
    ready.subarray(0, 7),
    ready.subarray(7),
    complete.subarray(0, 19),
    new Uint8Array(0),
    complete.subarray(19),
  ]);
  const progress: number[] = [];
  await sendBrotherStrips(
    fake.device,
    [new Uint8Array([5])],
    (n) => progress.push(n),
    () => {},
  );
  assert.deepEqual(progress, [1]);
  assert.equal(fake.writes.length, 4);
});

test('recovers one stalled status read without retrying print writes', async () => {
  const fake = fakeDevice([status(), status(1)]);
  const read = fake.device.transferIn;
  let reads = 0;
  const clears: unknown[] = [];
  fake.device.clearHalt = async (...args) => {
    clears.push(args);
  };
  fake.device.transferIn = async (...args) => {
    if (++reads === 1) return { status: 'stall' };
    return read(...args);
  };
  await sendBrotherStrips(
    fake.device,
    [new Uint8Array([5])],
    () => {},
    () => {},
  );
  assert.deepEqual(clears, [['in', 2]]);
  assert.equal(fake.writes.length, 4);
});

test('persistent status stall fails before any print is sent', async () => {
  const fake = fakeDevice([]);
  let clears = 0;
  fake.device.clearHalt = async () => {
    clears++;
  };
  fake.device.transferIn = async () => ({ status: 'stall' });
  await assert.rejects(
    sendBrotherStrips(
      fake.device,
      [new Uint8Array([5])],
      () => {},
      () => {
        assert.fail('must not start printing');
      },
    ),
    /reste bloqué/,
  );
  assert.equal(clears, 1);
  assert.equal(fake.writes.length, 3);
  assert.equal(fake.closed(), 1);
});

test('checks all status frames in a packet, including errors after completion', async () => {
  const packet = new Uint8Array(64);
  packet.set(status(1));
  packet.set(status(2, 1), 32);
  const fake = fakeDevice([status(), packet]);
  const progress: number[] = [];
  await assert.rejects(
    sendBrotherStrips(
      fake.device,
      [new Uint8Array([5])],
      (n) => progress.push(n),
      () => {},
    ),
    /Aucun rouleau/,
  );
  assert.deepEqual(progress, []);
});

test('stops remaining chunks after a read failure during a strip', async () => {
  const fake = fakeDevice([status()]);
  await assert.rejects(
    sendBrotherStrips(
      fake.device,
      [new Uint8Array(4096)],
      () => {},
      () => {},
    ),
    /disconnected/,
  );
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(fake.writes.length, 4); // init/status + at most the first chunk
  assert.equal(fake.closed(), 1);
});
