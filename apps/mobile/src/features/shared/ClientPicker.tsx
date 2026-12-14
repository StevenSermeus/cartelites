import { getSessionScope } from '../../auth/session';
import { BackdropSafeArea } from '../../components/workspace/BackdropSafeArea';
import { lookupSelectedContact } from '../../data/selectedContact';
import { MotionModal as Modal } from './MotionModal';
import { useTheme, type ThemeColors } from '../../theme/useFeatureTheme';
import { User, Search, CircleX, ChevronRight } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { usePagedData } from '../../data/usePagedData';
import { createSeller, readRecord } from '../../data/apiRepository';
import { Field } from './Field';
import { Pagination } from './Pagination';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import type { Seller } from '../../data/apiRepository';

export function ClientPicker({
  clients,
  value,
  onChange,
  onCreate,
  onResolved,
  label = 'Déposant',
}: {
  clients: Seller[];
  value: string;
  onChange: (id: string) => void;
  onCreate: () => void;
  onResolved?: (client: Seller) => void;
  label?: string;
}) {
  const { colors, dark } = useTheme();
  const styles = createStyles(colors);

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState(''),
    [email, setEmail] = useState(''),
    [phone, setPhone] = useState(''),
    [address, setAddress] = useState(''),
    [vatNumber, setVatNumber] = useState('');
  const [saving, setSaving] = useState(false),
    [error, setError] = useState('');
  const savingLock = useRef(false);
  const saveClient = async () => {
    if (savingLock.current || !name.trim()) return;
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Indiquez une adresse e-mail valide.');
      return;
    }
    savingLock.current = true;
    setSaving(true);
    setError('');
    try {
      const input = {
        name: name.trim(),
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        address: address.trim() || undefined,
        vatNumber: vatNumber.trim().toUpperCase() || undefined,
      };
      const result = await createSeller(input);
      const client = { ...input, _id: result.id };
      setResolved(client);
      onResolved?.(client);
      onChange(client._id);
      setCreating(false);
      setName('');
      setEmail('');
      setPhone('');
      setAddress('');
      setVatNumber('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Création impossible.');
    } finally {
      savingLock.current = false;
      setSaving(false);
    }
  };
  const [search, setSearch] = useState('');
  const [resolved, setResolved] = useState<Seller | null>(null);
  const [lookup, setLookup] = useState({ id: '', loading: false, error: '' }),
    [lookupRetry, setLookupRetry] = useState(0);
  const data = usePagedData<Seller>(
    '/sellers',
    { search: search.trim(), size: 10 },
    !value && !creating,
  );
  const selected =
    clients.find((client) => client._id === value) ?? (resolved?._id === value ? resolved : null);
  useEffect(() => {
    let active = true;
    const epoch = getSessionScope();
    if (!value || selected) {
      setLookup({ id: value, loading: false, error: '' });
      return;
    }
    setLookup({ id: value, loading: true, error: '' });
    void lookupSelectedContact(
      value,
      (id) => readRecord<Seller | null>('/sellers', id),
      () => active && epoch === getSessionScope(),
      (result) => {
        if (result.status === 'ready') {
          setResolved(result.contact);
          onResolved?.(result.contact);
          setLookup({ id: value, loading: false, error: '' });
        } else setLookup({ id: value, loading: false, error: result.message });
      },
    );
    return () => {
      active = false;
    };
  }, [value, selected?._id, lookupRetry]);
  const matches = data.items;
  return (
    <View>
      <Text style={[{ color: colors.text }, styles.label]}>{label}</Text>
      {creating ? (
        <Modal
          presentationStyle="fullScreen"
          animationType="slide"
          onRequestClose={() => {
            if (!saving) setCreating(false);
          }}
        >
          <BackdropSafeArea>
            <View style={{ padding: 16 }}>
              <Pressable
                accessibilityRole="button"
                disabled={saving}
                onPress={() => setCreating(false)}
                style={{ minHeight: 44, justifyContent: 'center' }}
              >
                <Text style={[{ color: colors.text }, styles.actionText]}>‹ Clients</Text>
              </Pressable>
              <Text
                accessibilityRole="header"
                style={[
                  { color: colors.text },
                  { fontSize: 28, fontWeight: '700', color: colors.text },
                ]}
              >
                Nouveau client
              </Text>
            </View>
            <KeyboardAvoidingView
              style={{ flex: 1 }}
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            >
              <ScrollView
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ padding: 16 }}
              >
                <View style={styles.form}>
                  <Field
                    label="Nom complet"
                    value={name}
                    onChangeText={setName}
                    editable={!saving}
                  />
                  <Field
                    label="E-mail pour recevoir le document"
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    editable={!saving}
                  />
                  <Field
                    label="Téléphone"
                    value={phone}
                    onChangeText={setPhone}
                    keyboardType="phone-pad"
                    editable={!saving}
                  />
                  <Field
                    label="Adresse"
                    value={address}
                    onChangeText={setAddress}
                    editable={!saving}
                  />
                  <Field label="Numéro de TVA (entreprise)" value={vatNumber} onChangeText={setVatNumber} editable={!saving} />
                  <Text style={[{ color: colors.text }, styles.hint]}>
                    L’adresse e-mail permet d’envoyer son exemplaire signé au client.
                  </Text>
                  {!!error && (
                    <Text
                      accessibilityRole="alert"
                      style={[{ color: colors.text }, { color: colors.danger }]}
                    >
                      {error}
                    </Text>
                  )}
                </View>
              </ScrollView>
              <View style={{ padding: 16, backgroundColor: colors.surface }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: saving || !name.trim(), busy: saving }}
                  disabled={saving || !name.trim()}
                  onPress={() => void saveClient()}
                  style={[
                    styles.create,
                    { backgroundColor: colors.accent, opacity: saving || !name.trim() ? 0.5 : 1 },
                  ]}
                >
                  <Text
                    style={{
                      color: colors.onAccent,
                      fontSize: 16,
                      fontWeight: '600',
                      textAlign: 'center',
                    }}
                  >
                    {saving ? 'Enregistrement…' : 'Créer et sélectionner ce client'}
                  </Text>
                </Pressable>
              </View>
            </KeyboardAvoidingView>
          </BackdropSafeArea>
        </Modal>
      ) : selected ? (
        <View style={styles.selected}>
          <View style={styles.mark}>
            <User size={17} color={colors.accent} />
          </View>
          <View style={styles.flex}>
            <Text style={[{ color: colors.text }, styles.name]}>{selected.name}</Text>
            {!!selected.vatNumber && <Text style={{ color: colors.secondary }}>Entreprise · TVA {selected.vatNumber}</Text>}
            <Text style={[{ color: colors.text }, styles.hint]}>
              {[selected.email, selected.phone].filter(Boolean).join(' · ') ||
                'Coordonnées non renseignées'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Changer de contact"
            style={styles.change}
            onPress={() => {
              onChange('');
              setSearch('');
            }}
          >
            <Text style={[{ color: colors.text }, styles.actionText]}>Changer</Text>
          </Pressable>
        </View>
      ) : value ? (
        <View
          style={{
            gap: 8,
            padding: 12,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 12,
          }}
        >
          <Text style={{ color: colors.text, fontWeight: '600' }}>
            Contact sélectionné conservé
          </Text>
          {lookup.id !== value || lookup.loading ? (
            <Text accessibilityLiveRegion="polite" style={{ color: colors.secondary }}>
              Chargement du contact…
            </Text>
          ) : (
            <Text accessibilityRole="alert" style={{ color: colors.danger }}>
              {lookup.error || 'Le contact n’a pas pu être chargé.'}
            </Text>
          )}
          <Pressable
            accessibilityRole="button"
            disabled={lookup.id === value && lookup.loading}
            onPress={() => setLookupRetry((retry) => retry + 1)}
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <Text style={{ color: colors.accent }}>Réessayer le contact</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onChange('');
              setSearch('');
            }}
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <Text style={{ color: colors.accent }}>Choisir un autre contact</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.search}>
            <Search size={19} color={colors.secondary} />
            <TextInput
              accessibilityLabel="Rechercher le déposant"
              value={search}
              onChangeText={setSearch}
              placeholder="Nom, e-mail ou téléphone"
              autoCapitalize="none"
              autoCorrect={false}
              style={[{ color: colors.text }, styles.input]}
              keyboardAppearance={dark ? 'dark' : 'light'}
              placeholderTextColor={colors.placeholder}
            />
            {!!search && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Effacer la recherche client"
                onPress={() => setSearch('')}
              >
                <CircleX size={19} color={colors.secondary} />
              </Pressable>
            )}
          </View>
          {!search.trim() && <Text style={[{ color: colors.text }, styles.label]}>Clients</Text>}
          {matches.map((client) => (
            <Pressable
              key={client._id}
              accessibilityRole="button"
              style={styles.result}
              onPress={() => {
                setResolved(client);
                onResolved?.(client);
                onChange(client._id);
                setSearch('');
              }}
            >
              <View style={styles.flex}>
                <Text style={[{ color: colors.text }, styles.name]}>{client.name}</Text>
                <Text style={[{ color: colors.text }, styles.hint]}>
                  {[client.email, client.phone].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <ChevronRight size={18} color={colors.secondary} />
            </Pressable>
          ))}
          {!data.loading && !data.error && !matches.length && (
            <Text style={[{ color: colors.text }, styles.hint]}>
              {search.trim()
                ? 'Aucun client trouvé. Vous pouvez créer sa fiche.'
                : 'Créez votre première fiche client.'}
            </Text>
          )}
          <Pagination data={data} />
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setCreating(true);
              if (!name.trim()) setName(search);
              setError('');
            }}
            style={styles.create}
          >
            <Text style={[{ color: colors.text }, styles.actionText]}>Créer une fiche client</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}
const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    form: { padding: 16, backgroundColor: colors.surface, borderRadius: 15 },
    label: { fontWeight: '600', marginBottom: 8, color: colors.text },
    flex: { flex: 1 },
    name: { fontWeight: '700', color: colors.text },
    hint: { color: colors.secondary, fontSize: 12, marginVertical: 5 },
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      paddingHorizontal: 12,
      minHeight: 48,
      marginBottom: 8,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      backgroundColor: colors.surface,
    },
    input: { flex: 1, paddingVertical: 10, color: colors.text, fontSize: 15 },
    result: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    selected: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 12,
      marginBottom: 14,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      backgroundColor: colors.accentSoft,
    },
    mark: {
      width: 34,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 17,
      backgroundColor: colors.accentSoft,
    },
    change: {
      paddingVertical: 7,
      paddingHorizontal: 9,
      borderRadius: 8,
      backgroundColor: colors.surface,
    },
    actionText: { color: colors.accent, fontSize: 12, fontWeight: '700' },
    create: {
      padding: 13,
      alignItems: 'center',
      borderRadius: 9,
      marginVertical: 8,
      backgroundColor: colors.background,
    },
  });
