import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, FlatList, TouchableOpacity, TextInput,
  StyleSheet, Alert, Platform, ScrollView,
  ActivityIndicator, Modal, RefreshControl, LayoutAnimation, UIManager
} from 'react-native';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, Feather } from '@expo/vector-icons';
import { useFonts, DMSans_400Regular, DMSans_700Bold } from '@expo-google-fonts/dm-sans';
import * as Clipboard from 'expo-clipboard';
import { s } from '../src/utils/scaling';
import { apiFetch } from '../src/api';
import { Colors, FontFamily, Radius, Spacing } from '../src/theme';

// ─────────────────────────────────────────────────────────────────────────────
// InviteCodeModal — shows the one-time code with a copy button
// ─────────────────────────────────────────────────────────────────────────────

function InviteCodeModal({ invite, onClose }) {
  const [copied, setCopied] = useState(false);
  if (!invite) return null;

  const copy = async () => {
    try {
      await Clipboard.setStringAsync(invite.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (_) {}
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={codeStyles.overlay}>
        <View style={codeStyles.card}>
          <Ionicons name="key" size={s(34)} color={Colors.primary} />
          <Text style={codeStyles.title}>Code d'invitation</Text>
          <Text style={codeStyles.sub}>
            Transmettez ce code à {invite.email}. Il l'entrera dans l'app via
            « J'ai un code d'invitation ».
          </Text>

          <TouchableOpacity style={codeStyles.codeBox} onPress={copy} activeOpacity={0.7}>
            <Text style={codeStyles.code}>{invite.code}</Text>
          </TouchableOpacity>

          <TouchableOpacity style={codeStyles.copyBtn} onPress={copy} activeOpacity={0.85}>
            <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={s(18)} color={Colors.onPrimary} />
            <Text style={codeStyles.copyText}>{copied ? 'Copié !' : 'Copier le code'}</Text>
          </TouchableOpacity>

          <Text style={codeStyles.expiry}>Valable une seule fois · à usage unique</Text>
          <TouchableOpacity onPress={onClose} style={codeStyles.closeBtn}>
            <Text style={codeStyles.closeText}>Fermer</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const codeStyles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', padding: s(24) },
  card: { width: '100%', maxWidth: s(360), backgroundColor: Colors.surface, borderRadius: Radius.lg, padding: s(24), alignItems: 'center', gap: s(10) },
  title: { fontFamily: FontFamily.bold, fontSize: s(18), color: Colors.onSurface },
  sub: { fontFamily: FontFamily.body, fontSize: s(13), color: Colors.onSurfaceVariant, textAlign: 'center' },
  codeBox: { backgroundColor: 'rgba(0,255,136,0.05)', borderWidth: 2, borderColor: Colors.primary + '55', borderRadius: Radius.md, paddingVertical: s(14), paddingHorizontal: s(28), marginTop: s(6) },
  code: { fontFamily: FontFamily.bold, fontSize: s(40), letterSpacing: s(8), color: Colors.primary, textAlign: 'center' },
  copyBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(8), backgroundColor: Colors.primary, borderRadius: Radius.full, paddingVertical: s(12), paddingHorizontal: s(24), marginTop: s(8), minWidth: s(180) },
  copyText: { fontFamily: FontFamily.bold, fontSize: s(15), color: Colors.onPrimary },
  expiry: { fontFamily: FontFamily.body, fontSize: s(11), color: Colors.onSurfaceVariant, marginTop: s(4) },
  closeBtn: { marginTop: s(6), padding: s(8) },
  closeText: { fontFamily: FontFamily.bold, fontSize: s(14), color: Colors.onSurfaceVariant },
});

// ─────────────────────────────────────────────────────────────────────────────
// ApiculteurFormModal — create / edit a beekeeper
// ─────────────────────────────────────────────────────────────────────────────

function ApiculteurFormModal({ visible, apiculteur, ruchers, onSave, onCancel }) {
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === 'web';
  const [nom, setNom] = useState('');
  const [prenom, setPrenom] = useState('');
  const [email, setEmail] = useState('');
  const [telephone, setTelephone] = useState('');
  const [selectedRucherIds, setSelectedRucherIds] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (apiculteur) {
      setNom(apiculteur.nom || '');
      setPrenom(apiculteur.prenom || '');
      setEmail(apiculteur.email || '');
      setTelephone(apiculteur.telephone || '');
      setSelectedRucherIds(
        (apiculteur.ruchers || apiculteur.rucherIds || []).map(r => String(r._id || r))
      );
    } else {
      setNom(''); setPrenom(''); setEmail(''); setTelephone('');
      setSelectedRucherIds([]);
    }
  }, [apiculteur, visible]);

  const toggleRucher = (id) => {
    const sid = String(id);
    setSelectedRucherIds(prev =>
      prev.includes(sid) ? prev.filter(r => r !== sid) : [...prev, sid]
    );
  };

  const handleSave = async () => {
    if (!nom.trim() || !email.trim()) {
      Alert.alert('Champs requis', 'Le nom et l\'email sont obligatoires.');
      return;
    }
    setSaving(true);
    await onSave({ nom: nom.trim(), prenom: prenom.trim(), email: email.trim(), telephone: telephone.trim(), rucherIds: selectedRucherIds });
    setSaving(false);
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet">
      <View style={[fStyles.container, {
        paddingTop: isWeb ? 0 : insets.top,
        paddingLeft: isWeb ? 0 : insets.left,
        paddingRight: isWeb ? 0 : insets.right,
        paddingBottom: isWeb ? 0 : insets.bottom,
      }]}>
        {/* Header */}
        <View style={fStyles.header}>
          <TouchableOpacity onPress={onCancel} style={fStyles.headerBtn} disabled={saving}>
            <Ionicons name="close" size={s(24)} color={Colors.onSurface} />
            <Text style={fStyles.headerBtnText}>Annuler</Text>
          </TouchableOpacity>
          <Text style={fStyles.headerTitle}>
            {apiculteur ? 'Modifier' : 'Nouvel apiculteur'}
          </Text>
          <TouchableOpacity onPress={handleSave} style={fStyles.saveBtn} disabled={saving}>
            {saving
              ? <ActivityIndicator size="small" color={Colors.onPrimary} />
              : <Text style={fStyles.saveBtnText}>Enregistrer</Text>}
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={fStyles.body}>
          {/* Identity section */}
          <View style={fStyles.card}>
            <Text style={fStyles.sectionTitle}>Identité</Text>

            <Text style={fStyles.label}>Nom *</Text>
            <TextInput
              style={fStyles.input}
              value={nom}
              onChangeText={setNom}
              placeholder="Nom de famille"
              placeholderTextColor={Colors.onSurfaceVariant + '66'}
            />

            <Text style={fStyles.label}>Prénom</Text>
            <TextInput
              style={fStyles.input}
              value={prenom}
              onChangeText={setPrenom}
              placeholder="Prénom"
              placeholderTextColor={Colors.onSurfaceVariant + '66'}
            />

            <Text style={fStyles.label}>Email *</Text>
            <TextInput
              style={fStyles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="email@exemple.fr"
              placeholderTextColor={Colors.onSurfaceVariant + '66'}
              keyboardType="email-address"
              autoCapitalize="none"
            />

            <Text style={fStyles.label}>Téléphone</Text>
            <TextInput
              style={fStyles.input}
              value={telephone}
              onChangeText={setTelephone}
              placeholder="+33 6 00 00 00 00"
              placeholderTextColor={Colors.onSurfaceVariant + '66'}
              keyboardType="phone-pad"
            />
          </View>

          {/* Rucher assignment section */}
          <View style={fStyles.card}>
            <Text style={fStyles.sectionTitle}>Ruchers assignés</Text>
            <Text style={fStyles.hint}>
              Sélectionnez les ruchers où cet apiculteur intervient.
            </Text>

            {ruchers.length === 0 && (
              <Text style={fStyles.emptyHint}>Aucun rucher disponible.</Text>
            )}

            {ruchers.map(rucher => {
              const isSelected = selectedRucherIds.includes(String(rucher._id));
              return (
                <TouchableOpacity
                  key={rucher._id}
                  style={[fStyles.rucherRow, isSelected && fStyles.rucherRowSelected]}
                  onPress={() => toggleRucher(rucher._id)}
                  activeOpacity={0.8}
                >
                  <View style={[fStyles.checkbox, isSelected && fStyles.checkboxSelected]}>
                    {isSelected && <Ionicons name="checkmark" size={s(14)} color={Colors.onPrimary} />}
                  </View>
                  <View style={fStyles.rucherInfo}>
                    <Text style={[fStyles.rucherName, isSelected && fStyles.rucherNameSelected]}>
                      {rucher.nom}
                    </Text>
                    {rucher.localisation?.adresse && (
                      <Text style={fStyles.rucherAddress} numberOfLines={1}>
                        {rucher.localisation.adresse}
                      </Text>
                    )}
                  </View>
                  <Ionicons
                    name="leaf-outline"
                    size={s(18)}
                    color={isSelected ? Colors.primary : Colors.onSurfaceVariant}
                  />
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const fStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.surfaceContainerLow },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: s(Spacing.lg), paddingVertical: s(Spacing.sm),
    backgroundColor: Colors.surface, borderBottomWidth: 1, borderColor: Colors.surfaceContainer,
  },
  headerBtn: { flexDirection: 'row', alignItems: 'center', gap: s(6), minWidth: s(80) },
  headerBtnText: { fontFamily: FontFamily.bold, fontSize: s(15), color: Colors.onSurface },
  headerTitle: { fontFamily: FontFamily.bold, fontSize: s(18), color: Colors.onSurface },
  saveBtn: {
    backgroundColor: Colors.primary, borderRadius: Radius.md,
    paddingVertical: s(12), paddingHorizontal: s(Spacing.md),
    minWidth: s(100), alignItems: 'center', justifyContent: 'center',
  },
  saveBtnText: { fontFamily: FontFamily.bold, fontSize: s(15), color: Colors.onPrimary },

  body: { padding: s(Spacing.md), gap: s(Spacing.md) },
  card: {
    backgroundColor: Colors.surface, borderRadius: Radius.lg,
    padding: s(Spacing.md), gap: s(6),
    borderWidth: 1, borderColor: Colors.surfaceContainer,
  },
  sectionTitle: { fontFamily: FontFamily.bold, fontSize: s(17), color: Colors.onSurface, marginBottom: s(4) },
  label: { fontFamily: FontFamily.body, fontSize: s(14), color: Colors.onSurfaceVariant, marginTop: s(8) },
  hint: { fontFamily: FontFamily.body, fontSize: s(13), color: Colors.onSurfaceVariant, marginBottom: s(8) },
  emptyHint: { fontFamily: FontFamily.body, fontSize: s(14), color: Colors.onSurfaceVariant, textAlign: 'center', paddingVertical: s(20) },
  input: {
    marginTop: s(4), borderWidth: 1, borderColor: Colors.surfaceContainer,
    borderRadius: Radius.md, paddingHorizontal: s(14), height: s(52),
    fontFamily: FontFamily.bold, fontSize: s(15), color: Colors.onSurface,
    backgroundColor: Colors.surfaceContainerLow,
  },
  rucherRow: {
    flexDirection: 'row', alignItems: 'center', gap: s(12),
    padding: s(14), borderRadius: Radius.md, marginTop: s(8),
    borderWidth: 1.5, borderColor: Colors.surfaceContainer,
    backgroundColor: Colors.surfaceContainerLow,
  },
  rucherRowSelected: { borderColor: Colors.primary, backgroundColor: 'rgba(0,255,136,0.1)' },
  checkbox: {
    width: s(22), height: s(22), borderRadius: s(6),
    borderWidth: 2, borderColor: Colors.surfaceContainer,
    backgroundColor: Colors.surfaceContainerLow,
    alignItems: 'center', justifyContent: 'center',
  },
  checkboxSelected: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  rucherInfo: { flex: 1 },
  rucherName: { fontFamily: FontFamily.bold, fontSize: s(15), color: Colors.onSurface },
  rucherNameSelected: { color: Colors.primary },
  rucherAddress: { fontFamily: FontFamily.body, fontSize: s(12), color: Colors.onSurfaceVariant, marginTop: s(2) },
});

// ─────────────────────────────────────────────────────────────────────────────
// ApiculteurCard — single list item
// ─────────────────────────────────────────────────────────────────────────────

function ApiculteurCard({ apiculteur, onEdit, onDelete }) {
  const initials = [apiculteur.prenom?.[0], apiculteur.nom?.[0]]
    .filter(Boolean).join('').toUpperCase() || '?';

  return (
    <TouchableOpacity 
      style={cStyles.card} 
      onPress={onEdit} 
      onLongPress={onDelete}
      activeOpacity={0.7}
    >
      {/* Avatar */}
      <View style={cStyles.avatar}>
        <Text style={cStyles.avatarText}>{initials}</Text>
      </View>

      {/* Info */}
      <View style={cStyles.info}>
        <Text style={cStyles.name} numberOfLines={1}>
          {apiculteur.displayName || apiculteur.nom}
        </Text>
        <Text style={cStyles.email} numberOfLines={1}>{apiculteur.email}</Text>
        {apiculteur.telephone ? (
          <Text style={cStyles.phone}>{apiculteur.telephone}</Text>
        ) : null}

        {/* Pending invitation: show the code with a copy button */}
        {apiculteur.status === 'PENDING' && apiculteur.code ? (
          <View style={cStyles.pendingRow}>
            <View style={cStyles.pendingBadge}>
              <Ionicons name="time-outline" size={s(11)} color={Colors.onSurfaceVariant} />
              <Text style={cStyles.pendingText}>Invitation en attente</Text>
            </View>
            <TouchableOpacity
              style={cStyles.codePill}
              onPress={async () => { try { await Clipboard.setStringAsync(apiculteur.code); } catch (_) {} }}
              activeOpacity={0.7}
            >
              <Text style={cStyles.codePillText}>{apiculteur.code}</Text>
              <Ionicons name="copy-outline" size={s(12)} color={Colors.primary} />
            </TouchableOpacity>
          </View>
        ) : (
          /* Assigned ruchers pills */
          <View style={cStyles.tagRow}>
            {(apiculteur.ruchers || []).length === 0
              ? <Text style={cStyles.noRucher}>Aucun rucher assigné</Text>
              : (apiculteur.ruchers || []).map(r => (
                <View key={r._id} style={cStyles.tag}>
                  <Ionicons name="leaf" size={s(11)} color={Colors.primary} />
                  <Text style={cStyles.tagText} numberOfLines={1}>{r.nom}</Text>
                </View>
              ))
            }
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
}

const cStyles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: s(14),
    backgroundColor: Colors.surface, borderRadius: Radius.lg,
    padding: s(16), marginBottom: s(10),
    borderWidth: 1, borderColor: Colors.surfaceContainer,
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04, shadowRadius: 3, elevation: 1,
  },
  avatar: {
    width: s(48), height: s(48), borderRadius: s(24),
    backgroundColor: Colors.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontFamily: FontFamily.bold, fontSize: s(18), color: Colors.surface },
  info: { flex: 1 },
  name: { fontFamily: FontFamily.bold, fontSize: s(16), color: Colors.onSurface },
  email: { fontFamily: FontFamily.body, fontSize: s(13), color: Colors.onSurfaceVariant, marginTop: s(2) },
  phone: { fontFamily: FontFamily.body, fontSize: s(12), color: Colors.onSurfaceVariant, marginTop: s(1) },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: s(6), marginTop: s(8) },
  tag: {
    flexDirection: 'row', alignItems: 'center', gap: s(4),
    backgroundColor: 'rgba(0,255,136,0.05)', borderRadius: Radius.full,
    paddingHorizontal: s(10), paddingVertical: s(4),
    borderWidth: 1, borderColor: Colors.primary + '44',
  },
  tagText: { fontFamily: FontFamily.bold, fontSize: s(11), color: Colors.primary },
  noRucher: { fontFamily: FontFamily.body, fontSize: s(12), color: Colors.onSurfaceVariant + '88', fontStyle: 'italic' },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: s(8), marginTop: s(8), flexWrap: 'wrap' },
  pendingBadge: { flexDirection: 'row', alignItems: 'center', gap: s(4), backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.full, paddingHorizontal: s(8), paddingVertical: s(3) },
  pendingText: { fontFamily: FontFamily.bold, fontSize: s(10), color: Colors.onSurfaceVariant },
  codePill: { flexDirection: 'row', alignItems: 'center', gap: s(6), backgroundColor: 'rgba(0,255,136,0.05)', borderRadius: Radius.full, paddingHorizontal: s(10), paddingVertical: s(4), borderWidth: 1, borderColor: Colors.primary + '55' },
  codePillText: { fontFamily: FontFamily.bold, fontSize: s(13), letterSpacing: s(2), color: Colors.primary },
});

// ─────────────────────────────────────────────────────────────────────────────
// ApiculteurListScreen — main screen
// ─────────────────────────────────────────────────────────────────────────────

export default function ApiculteurListScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === 'web';

  const [apiculteurs, setApiculteurs] = useState([]);
  const [ruchers, setRuchers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [formVisible, setFormVisible] = useState(false);
  const [editTarget, setEditTarget] = useState(null); // null = create mode
  const [inviteCode, setInviteCode] = useState(null); // { code, email } when an invite was just created

  const [fontsLoaded] = useFonts({ DMSans_400Regular, DMSans_700Bold });

  // ── Fetch data ──────────────────────────────────────────────────────────────

  const fetchAll = useCallback(async () => {
    try {
      const [aRes, rRes] = await Promise.all([
        apiFetch('/apiculteurs'),
        apiFetch('/ruchers'),
      ]);
      if (!aRes.ok || !rRes.ok) throw new Error('Erreur serveur');
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setApiculteurs(await aRes.json());
      setRuchers(await rRes.json());
    } catch (err) {
      Alert.alert('Erreur', err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
    const unsub = navigation.addListener('focus', fetchAll);
    return unsub;
  }, [navigation, fetchAll]);

  // ── Create / Update ─────────────────────────────────────────────────────────

  const openCreate = () => { setEditTarget(null); setFormVisible(true); };
  const openEdit = (apiculteur) => { setEditTarget(apiculteur); setFormVisible(true); };
  const closeForm = () => setFormVisible(false);

  const handleSave = async (data) => {
    const BASE = '/apiculteurs';
    const isEdit = !!editTarget;
    const url = isEdit ? `${BASE}/${editTarget._id}` : BASE;
    const method = isEdit ? 'PUT' : 'POST';

    const res = await apiFetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      Alert.alert('Erreur', body.message || 'Impossible de sauvegarder.');
      return;
    }

    setFormVisible(false);

    // Creating a beekeeper issues an INVITATION — show the short code on screen
    // with a copy button so the manager can hand it over.
    if (!isEdit) {
      const body = await res.json().catch(() => ({}));
      if (body.code) {
        setInviteCode({ code: body.code, email: body.email });
      }
    }
    fetchAll();
  };

  // ── Delete ──────────────────────────────────────────────────────────────────

  const confirmDelete = (apiculteur) => {
    const name = apiculteur.displayName || apiculteur.nom;
    const msg = `Supprimer ${name} ?\n\nLes inspections existantes conserveront son nom en archive.`;

    const doDelete = async () => {
      const res = await apiFetch(`/apiculteurs/${apiculteur._id}`, { method: 'DELETE' });
      if (!res.ok) { Alert.alert('Erreur', 'Impossible de supprimer.'); return; }
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setApiculteurs(prev => prev.filter(a => a._id !== apiculteur._id));
    };

    if (Platform.OS === 'web') {
      if (window.confirm(msg)) doDelete();
    } else {
      Alert.alert('Supprimer', msg, [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Supprimer', style: 'destructive', onPress: doDelete },
      ]);
    }
  };

  // ── Render ──────────────────────────────────────────────────────────────────

  if (!fontsLoaded) return null;

  return (
    <SafeAreaView style={styles.root}>
      <View style={[
        styles.container,
        {
          paddingTop: isWeb ? 0 : insets.top,
          paddingLeft: isWeb ? 0 : insets.left,
          paddingRight: isWeb ? 0 : insets.right,
          paddingBottom: isWeb ? 0 : insets.bottom,
        }
      ]}>

        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
            <Ionicons name="chevron-back" size={s(22)} color={Colors.onSurface} />
            <Text style={styles.backText}>Ruchers</Text>
          </TouchableOpacity>

          <Text style={styles.title}>Apiculteurs</Text>

          <TouchableOpacity style={styles.addBtn} onPress={openCreate} activeOpacity={0.85}>
            <Ionicons name="add" size={s(20)} color={Colors.onPrimary} />
            <Text style={styles.addBtnText}>Ajouter</Text>
          </TouchableOpacity>
        </View>

        {/* Subtitle */}
        <View style={styles.subtitleRow}>
          <Ionicons name="people-outline" size={s(15)} color={Colors.onSurfaceVariant} />
          <Text style={styles.subtitle}>
            {apiculteurs.length} apiculteur{apiculteurs.length !== 1 ? 's' : ''} enregistré{apiculteurs.length !== 1 ? 's' : ''}
          </Text>
        </View>

        {/* Content */}
        {loading ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={Colors.primary} />
          </View>
        ) : apiculteurs.length === 0 ? (
          <View style={styles.emptyState}>
            <View style={styles.emptyIcon}>
              <Ionicons name="person-outline" size={s(48)} color={Colors.surfaceContainer} />
            </View>
            <Text style={styles.emptyTitle}>Aucun apiculteur</Text>
            <Text style={styles.emptySubtitle}>
              Ajoutez vos apiculteurs et assignez-les à leurs ruchers.
            </Text>
            <TouchableOpacity style={styles.emptyBtn} onPress={openCreate} activeOpacity={0.85}>
              <Ionicons name="add" size={s(18)} color={Colors.onPrimary} />
              <Text style={styles.emptyBtnText}>Ajouter le premier apiculteur</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <FlatList
            data={apiculteurs}
            keyExtractor={item => item._id}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => { setRefreshing(true); fetchAll(); }}
                tintColor={Colors.primary}
                colors={[Colors.primary]}
              />
            }
            renderItem={({ item }) => (
              <ApiculteurCard
                apiculteur={item}
                onEdit={() => openEdit(item)}
                onDelete={() => confirmDelete(item)}
              />
            )}
          />
        )}
      </View>

      {/* Create/Edit modal */}
      <ApiculteurFormModal
        visible={formVisible}
        apiculteur={editTarget}
        ruchers={ruchers}
        onSave={handleSave}
        onCancel={closeForm}
      />

      {/* One-time invite code with copy button */}
      <InviteCodeModal invite={inviteCode} onClose={() => setInviteCode(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  container: { flex: 1 },

  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: s(Spacing.lg), paddingVertical: s(Spacing.sm),
    backgroundColor: Colors.surface, borderBottomWidth: 1, borderColor: Colors.surfaceContainer,
    minHeight: s(60),
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: s(4), minWidth: s(80) },
  backText: { fontFamily: FontFamily.bold, fontSize: s(15), color: Colors.onSurface },
  title: { fontFamily: FontFamily.bold, fontSize: s(20), color: Colors.onSurface },
  addBtn: {
    flexDirection: 'row', alignItems: 'center', gap: s(6),
    backgroundColor: Colors.primary, borderRadius: Radius.full,
    paddingVertical: s(10), paddingHorizontal: s(Spacing.md),
    minWidth: s(100), justifyContent: 'center',
  },
  addBtnText: { fontFamily: FontFamily.bold, fontSize: s(14), color: Colors.onPrimary },

  subtitleRow: {
    flexDirection: 'row', alignItems: 'center', gap: s(6),
    paddingHorizontal: s(Spacing.lg), paddingVertical: s(12),
    backgroundColor: Colors.surface, borderBottomWidth: 1, borderColor: Colors.surfaceContainer,
  },
  subtitle: { fontFamily: FontFamily.body, fontSize: s(13), color: Colors.onSurfaceVariant },

  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  list: { padding: s(Spacing.lg), paddingBottom: s(60) },

  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: s(Spacing.xl) },
  emptyIcon: {
    width: s(100), height: s(100), borderRadius: Radius.full,
    backgroundColor: Colors.surfaceContainerLow,
    alignItems: 'center', justifyContent: 'center', marginBottom: s(Spacing.lg),
  },
  emptyTitle: { fontFamily: FontFamily.bold, fontSize: s(20), color: Colors.onSurface, marginBottom: s(8) },
  emptySubtitle: {
    fontFamily: FontFamily.body, fontSize: s(14), color: Colors.onSurfaceVariant,
    textAlign: 'center', maxWidth: s(280), marginBottom: s(Spacing.xl),
  },
  emptyBtn: {
    flexDirection: 'row', alignItems: 'center', gap: s(8),
    backgroundColor: Colors.primary, borderRadius: Radius.full,
    paddingVertical: s(14), paddingHorizontal: s(Spacing.xl),
  },
  emptyBtnText: { fontFamily: FontFamily.bold, fontSize: s(15), color: Colors.onPrimary },
});
