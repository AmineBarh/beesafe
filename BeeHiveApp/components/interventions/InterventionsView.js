import React, { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, Platform, Dimensions, DeviceEventEmitter } from 'react-native';
import { Feather } from '@expo/vector-icons';
import InterventionFormModal from './InterventionFormModal';
import { apiFetch, fetchMe } from '../../src/api';
import { Colors, FontFamily, Radius, Spacing } from '../../src/theme';

const { width: SCREEN_W } = Dimensions.get('window');
const sc = (size) => Math.round(size * Math.min(SCREEN_W / 1280, 1));

// ── Local tokens ─────────────────────────────────────────────────────────────

const WARNING = Colors.secondary;
const BORDER = Colors.surfaceContainer;
const MUTED = Colors.onSurfaceVariant;

// ── Helpers ──────────────────────────────────────────────────────────────────

const getStatus = (item) => {
  if (item.sanitaire?.presenceVaroa) return { label: 'CRITIQUE', bg: Colors.error, fg: Colors.surface };
  if (item.evenements?.essaimage || item.evenements?.division) return { label: 'ALERTE', bg: WARNING, fg: Colors.surface };
  return { label: 'NORMAL', bg: Colors.primary, fg: Colors.onPrimary };
};

const fmtDate = (d) => {
  if (!d) return '–';
  const dt = new Date(d);
  return isNaN(dt) ? d : dt.toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
};

const fmtDateTime = (d) => {
  if (!d) return '';
  const dt = new Date(d);
  return isNaN(dt) ? d : dt.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) +
    ' à ' + dt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
};

// ── Field cell ───────────────────────────────────────────────────────────────

function FieldCell({ icon, label, value, trueColor, falseColor }) {
  if (value === undefined || value === null || value === '') return null;
  const isBool = typeof value === 'boolean';
  const display = isBool ? (value ? 'Oui' : 'Non') : String(value);
  let color = Colors.onSurface;
  if (isBool) color = value ? (trueColor || Colors.brandForest) : (falseColor || MUTED);
  return (
    <View style={styles.fieldCell}>
      <View style={styles.fieldCellLabel}>
        <Feather name={icon} size={14} color={Colors.brandTertiary} />
        <Text style={styles.fieldLabelText}>{label}</Text>
      </View>
      <Text style={[styles.fieldValue, { color }]}>{display}</Text>
    </View>
  );
}

// ── Section divider ──────────────────────────────────────────────────────────

function SectionHeader({ icon, title }) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionLabelRow}>
        <Feather name={icon} size={16} color={Colors.brandForest} />
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      <View style={styles.sectionDivider} />
    </View>
  );
}

// ── Section wrapper (only renders if it has visible children) ─────────────────

function Section({ icon, title, children }) {
  // Filter out null / undefined children
  const visible = React.Children.toArray(children).filter(Boolean);
  if (visible.length === 0) return null;
  return (
    <View style={styles.sectionBlock}>
      <SectionHeader icon={icon} title={title} />
      <View style={styles.sectionGrid}>{visible}</View>
    </View>
  );
}

// ── Main component ───────────────────────────────────────────────────────────

export default function InterventionsView({ nodeId, rucheId, rucherId }) {
  const [showForm, setShowForm] = useState(false);
  const [editData, setEditData] = useState(null);
  const [interventions, setInterventions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [autoStartVoice, setAutoStartVoice] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);

  useEffect(() => { fetchInterventions(); }, [nodeId, rucheId]);

  useEffect(() => {
    let cancelled = false;
    fetchMe()
      .then((u) => { if (!cancelled) setCurrentUser(u); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener('onHardwareButtonDoublePress', (data) => {
      if (data.button === 'volume_down' && !showForm) {
        setEditData(null);
        setAutoStartVoice(true);
        setShowForm(true);
      }
    });
    return () => subscription.remove();
  }, [showForm]);

  const fetchInterventions = async () => {
    try {
      setLoading(true);
      let url;
      if (rucheId) url = `/interventions?rucheId=${rucheId}`;
      else if (nodeId) url = `/interventions/${nodeId}`;
      else { setInterventions([]); setLoading(false); return; }
      const res = await apiFetch(url);
      const data = await res.json();
      setInterventions(Array.isArray(data) ? data : []);
    } catch (err) { console.error('Fetch error:', err); }
    finally { setLoading(false); }
  };

  const handleSave = async (formData) => {
    try {
      const isUpdate = !!formData._id;
      const url = isUpdate ? `/interventions/${formData._id}` : '/interventions';
      const res = await apiFetch(url, {
        method: isUpdate ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...formData, nodeId }),
      });
      if (res.ok) { fetchInterventions(); setShowForm(false); setEditData(null); setAutoStartVoice(false); }
      else {
        const text = await res.text();
        let msg = 'Erreur inconnue';
        try { msg = JSON.parse(text).message || msg; } catch (_) { msg = `Status ${res.status}`; }
        alert(`Erreur: ${msg}`);
      }
    } catch (err) { alert('Erreur de connexion au serveur'); }
  };

  const handleDelete = async (id) => {
    try {
      const res = await apiFetch(`/interventions/${id}`, { method: 'DELETE' });
      if (res.ok) fetchInterventions();
    } catch (err) { console.error('Delete error:', err); }
  };

  const confirmDelete = (id) => {
    const msg = 'Supprimer cette intervention ?';
    if (Platform.OS === 'web') { if (window.confirm(msg)) handleDelete(id); }
    else Alert.alert('Supprimer', msg, [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Supprimer', style: 'destructive', onPress: () => handleDelete(id) },
    ]);
  };

  const openEdit = (item) => {
    setEditData(item);
    setShowForm(true);
  };

  const handleOpenCreate = () => { setEditData(null); setShowForm(true); };

  const addButtonContent = (
    <TouchableOpacity style={styles.addBtn} activeOpacity={0.8} onPress={handleOpenCreate}>
      <Feather name="plus-circle" size={22} color={Colors.onPrimary} />
      <Text style={styles.addBtnText}>Nouvelle Inspection</Text>
    </TouchableOpacity>
  );

  // ── Render ──────────────────────────────────────────────────────────────

  return (
    <View style={styles.root}>
      {/* Header */}
      <Text style={styles.title}>Interventions - Ruche {nodeId}</Text>
      <Text style={styles.subtitle}>
        {interventions.length} intervention{interventions.length !== 1 ? 's' : ''} enregistrée{interventions.length !== 1 ? 's' : ''}
      </Text>

      {addButtonContent}

      {loading ? (
        <ActivityIndicator size="large" color={Colors.primary} style={{ marginTop: 30 }} />
      ) : interventions.length === 0 ? (
        /* ── Empty state ─────────────────────────────────────────────── */
        <View style={styles.emptyState}>
          <Feather name="clipboard" size={56} color={Colors.brandTertiary} />
          <Text style={styles.emptyText}>Aucune intervention enregistrée</Text>
          <Text style={styles.emptyHint}>Appuyez sur + pour ajouter la première inspection</Text>
          {addButtonContent}
        </View>
      ) : (
        /* ── Card list ───────────────────────────────────────────────── */
        interventions.map((item, index) => {
          const status = getStatus(item);
          return (
            <View key={item._id || index} style={styles.card}>

              {/* ── CARD HEADER ────────────────────────────────────────── */}
              <View style={styles.cardHeader}>
                <View style={styles.cardHeaderLeft}>
                  <Text style={styles.cardDate}>{fmtDate(item.dateInspection)}</Text>
                  <Text style={styles.cardBeekeeper}>Par {item.apiculteurNom || item.apiculteur || 'Inconnu'}</Text>
                </View>
                <View style={styles.cardHeaderRight}>
                  <View style={[styles.statusBadge, { backgroundColor: status.bg }]}>
                    <Text style={[styles.statusBadgeText, { color: status.fg }]}>{status.label}</Text>
                  </View>
                  {(item.modifiedAt || item.updatedAt) && (
                    <Text style={styles.modifiedText}>Modifié le {fmtDateTime(item.modifiedAt || item.updatedAt)}</Text>
                  )}
                </View>
              </View>

              {/* ── SECTION: COLONIE ───────────────────────────────────── */}
              <View style={styles.cardBody}>
                <Section icon="grid" title="Colonie">
                  <FieldCell icon="eye" label="Reine vue" value={item.observations?.reineVue} trueColor={Colors.brandForest} falseColor={Colors.error} />
                  <FieldCell icon="git-branch" label="Cellules royales" value={item.observations?.cellulesRoyales} trueColor={WARNING} falseColor={Colors.brandForest} />
                  <FieldCell icon="sun" label="Œufs du jour" value={item.observations?.oeufsDuJour} />
                  <FieldCell icon="activity" label="Force colonie" value={item.sante?.forceColonie} />
                  <FieldCell icon="smile" label="Comportement" value={item.sante?.comportement} />
                  <FieldCell icon="check-circle" label="Couvain régulier" value={item.sante?.couvainRegulier} />
                  <FieldCell icon="file-text" label="Historique reine" value={item.observations?.historiqueReine} />
                  <FieldCell icon="tool" label="Action reine" value={item.observations?.reineAction} />
                </Section>

                {/* ── SECTION: RUCHE ─────────────────────────────────────── */}
                <Section icon="box" title="Ruche">
                  <FieldCell icon="grid" label="Cadres couvain" value={item.cadres?.couvain} />
                  <FieldCell icon="grid" label="Cadres nourriture" value={item.cadres?.nourriture} />
                  <FieldCell icon="grid" label="Cadres vides" value={item.cadres?.vides} />
                  <FieldCell icon="layers" label="Cadres corps" value={item.materiel?.nbCadresCorps} />
                  <FieldCell icon="layers" label="Nb hausses" value={item.materiel?.nbHausses} />
                  <FieldCell icon="refresh-cw" label="Remplacement" value={item.cadres?.remplacement} />
                  <FieldCell icon="shield" label="Grille à reine" value={item.materiel?.grilleReine} />
                  {item.cadres?.quelCadre ? <FieldCell icon="info" label="Quel cadre" value={item.cadres.quelCadre} /> : null}
                  {item.nourrissement?.length > 0 && (
                    <FieldCell icon="coffee" label="Nourrissement" value={item.nourrissement.join(', ')} />
                  )}
                </Section>

                {/* ── SECTION: SANTÉ ─────────────────────────────────────── */}
                <Section icon="shield" title="Santé">
                  <FieldCell icon="alert-triangle" label="Varroa" value={item.sanitaire?.presenceVaroa} trueColor={Colors.error} falseColor={Colors.brandForest} />
                  {item.sanitaire?.traitement ? <FieldCell icon="thermometer" label="Traitement" value={item.sanitaire.traitement} /> : null}
                  <FieldCell icon="zap" label="Essaimage" value={item.evenements?.essaimage} trueColor={Colors.error} falseColor={Colors.brandForest} />
                  <FieldCell icon="scissors" label="Division" value={item.evenements?.division} trueColor={WARNING} falseColor={Colors.brandForest} />
                  {item.evenements?.nouvelleRuche ? <FieldCell icon="home" label="Nouvelle ruche" value={item.evenements.nouvelleRuche} /> : null}
                  {item.recolte?.dateRecolte ? <FieldCell icon="calendar" label="Date récolte" value={item.recolte.dateRecolte} /> : null}
                  {item.recolte?.nbCadresHausse ? <FieldCell icon="layers" label="Cadres hausse" value={item.recolte.nbCadresHausse} /> : null}
                </Section>
              </View>

              {/* ── CARD FOOTER ────────────────────────────────────────── */}
              <View style={styles.cardFooter}>
                <Text style={styles.createdAt}>
                  {item.createdAt ? `Créé le ${fmtDate(item.createdAt)}` : ''}
                </Text>
                <View style={styles.footerActions}>
                  <TouchableOpacity style={styles.footerBtn} activeOpacity={0.7} onPress={() => openEdit(item)}>
                    <Feather name="edit-2" size={18} color={MUTED} />
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.footerBtn} activeOpacity={0.7} onPress={() => confirmDelete(item._id)}>
                    <Feather name="trash-2" size={18} color={Colors.error} />
                  </TouchableOpacity>
                </View>
              </View>

            </View>
          );
        })
      )}

      <InterventionFormModal
        visible={showForm}
        nodeId={nodeId}
        rucherId={rucherId}
        initialData={editData}
        autoStartVoice={autoStartVoice}
        apiculteurDefault={currentUser?.displayName || ''}
        apiculteurIdDefault={currentUser?._id || currentUser?.id || null}
        onSave={handleSave}
        onCancel={() => { setShowForm(false); setEditData(null); setAutoStartVoice(false); }}
      />
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { paddingTop: sc(Spacing.xs) },

  /* Header */
  title: { fontFamily: FontFamily.bold, fontSize: sc(22), color: Colors.onSurface, marginBottom: sc(4), paddingHorizontal: sc(Spacing.xs) },
  subtitle: { fontFamily: FontFamily.body, fontSize: sc(14), color: MUTED, marginBottom: sc(Spacing.md), paddingHorizontal: sc(Spacing.xs) },

  /* Add button */
  addBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.primary, borderRadius: sc(Radius.lg), height: sc(56),
    paddingHorizontal: sc(Spacing.lg), gap: sc(10), marginBottom: sc(Spacing.md),
  },
  addBtnText: { fontFamily: FontFamily.bold, fontSize: sc(16), color: Colors.onPrimary },

  /* Empty state */
  emptyState: { alignItems: 'center', justifyContent: 'center', paddingVertical: sc(50), gap: sc(12) },
  emptyText: { fontFamily: FontFamily.bold, fontSize: sc(18), color: Colors.onSurfaceVariant, textAlign: 'center' },
  emptyHint: { fontFamily: FontFamily.body, fontSize: sc(14), color: MUTED, textAlign: 'center', marginBottom: sc(Spacing.md) },

  /* ── Card ─────────────────────────────────────────────────────────────────── */
  card: {
    backgroundColor: Colors.surface, borderRadius: sc(Radius.lg), marginBottom: sc(Spacing.md),
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: BORDER,
  },

  /* Card header */
  cardHeader: {
    backgroundColor: Colors.brandForest, flexDirection: 'row',
    justifyContent: 'space-between', alignItems: 'flex-start',
    paddingVertical: sc(Spacing.md), paddingHorizontal: sc(20),
  },
  cardHeaderLeft: { flex: 1 },
  cardDate: { fontFamily: FontFamily.bold, fontSize: sc(18), color: Colors.surface },
  cardBeekeeper: { fontFamily: FontFamily.body, fontSize: sc(13), color: 'rgba(255,255,255,0.7)', marginTop: sc(2) },
  cardHeaderRight: { alignItems: 'flex-end', gap: sc(6) },
  statusBadge: {
    paddingVertical: sc(6), paddingHorizontal: sc(14), borderRadius: sc(Radius.full),
  },
  statusBadgeText: { fontFamily: FontFamily.bold, fontSize: sc(12), textTransform: 'uppercase', letterSpacing: 0.8 },
  modifiedText: { fontFamily: FontFamily.body, fontSize: sc(10), color: 'rgba(255,255,255,0.5)' },

  /* Card body */
  cardBody: { paddingHorizontal: sc(20), paddingTop: sc(Spacing.md), paddingBottom: sc(Spacing.sm) },

  /* Sections */
  sectionBlock: { marginBottom: sc(Spacing.md) },
  sectionHeader: { marginBottom: sc(Spacing.sm) },
  sectionLabelRow: { flexDirection: 'row', alignItems: 'center', gap: sc(Spacing.sm) },
  sectionTitle: { fontFamily: FontFamily.bold, fontSize: sc(13), color: Colors.brandForest, textTransform: 'uppercase', letterSpacing: 0.6 },
  sectionDivider: { height: 1, backgroundColor: BORDER, marginTop: sc(Spacing.sm) },

  /* 3-column field grid */
  sectionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: sc(Spacing.sm), marginTop: sc(Spacing.sm) },

  /* Field cell */
  fieldCell: {
    backgroundColor: Colors.surfaceContainerLow, borderRadius: sc(12), padding: sc(12),
    minWidth: '30%', flexGrow: 1, flexBasis: '30%',
    borderWidth: 1, borderColor: BORDER,
  },
  fieldCellLabel: { flexDirection: 'row', alignItems: 'center', gap: sc(5), marginBottom: sc(6) },
  fieldLabelText: { fontFamily: FontFamily.body, fontSize: sc(10), color: MUTED, textTransform: 'uppercase', letterSpacing: 0.5 },
  fieldValue: { fontFamily: FontFamily.bold, fontSize: sc(15) },

  /* Card footer */
  cardFooter: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    backgroundColor: Colors.background, paddingVertical: sc(12), paddingHorizontal: sc(20),
    borderTopWidth: 1, borderTopColor: BORDER,
  },
  createdAt: { fontFamily: FontFamily.body, fontSize: sc(11), color: MUTED },
  footerActions: { flexDirection: 'row', gap: sc(Spacing.sm) },
  footerBtn: {
    width: sc(44), height: sc(44), borderRadius: sc(Radius.full),
    alignItems: 'center', justifyContent: 'center',
  },
});
