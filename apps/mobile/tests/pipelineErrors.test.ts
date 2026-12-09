import test from 'node:test';
import assert from 'node:assert/strict';
import {
  atRecognitionStage,
  RecognitionPipelineError,
} from '../modules/cardcorpus-runtime/pipelineErrors';

test('native preparation errors identify model stage and preserve original details', async () => {
  const native = new Error(
    "Invalid tensor option 'width': expected an integer from 1 to 2048, received 224.5",
  );
  await assert.rejects(
    atRecognitionStage('matcher.prepare', async () => {
      throw native;
    }),
    (error) => {
      assert.ok(error instanceof RecognitionPipelineError);
      assert.equal(error.stage, 'matcher.prepare');
      assert.equal(error.cause, native);
      assert.match(error.message, /matcher\.prepare/);
      assert.match(error.message, /width.*224\.5/);
      return true;
    },
  );
});
test('nested operations retain the precise failing stage instead of replacing it', async () => {
  await assert.rejects(
    atRecognitionStage('photo', () =>
      atRecognitionStage('numberReader.inference [180x1x48x384]', async () => {
        throw { message: 'Invalid tensor length: expected 13271040 bytes, found 0' };
      }),
    ),
    (error) => {
      assert.ok(error instanceof RecognitionPipelineError);
      assert.match(error.message, /numberReader\.inference/);
      assert.doesNotMatch(error.message, /\[photo\]/);
      assert.match(error.message, /found 0/);
      return true;
    },
  );
});
