import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, TextInput, ScrollView, TouchableOpacity,
  StyleSheet, Modal, Platform, Animated,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import PropTypes from 'prop-types';
import { s } from '../src/utils/scaling';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Colors, FontFamily, Radius, Spacing } from '../src/theme';
import { useVoiceInspection } from '../hooks/useVoiceInspection';

const ensureYmdFormat = (dateInput, optional = false) => {
  if (!dateInput) return optional ? '' : new Date().toISOString().split('T')[0];
  if (typeof dateInput === 'string') {
    const slashParts = dateInput.split('/');
    if (slashParts.length === 3) {
      const [d, m, y] = slashParts;
      if (d.length <= 2 && m.length <= 2 && y.length === 4) {
        return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
      }
    }
    const dashParts = dateInput.split('-');
    if (dashParts.length === 3 && dashParts[0].length === 4) {
      return dateInput;
    }
  }
  const parsed = new Date(dateInput);
  if (!isNaN(parsed.getTime())) {
    return parsed.toISOString().split('T')[0];
  }
  return optional ? '' : new Date().toISOString().split('T')[0];
};

export default function InterventionFormModal({
  visible,
  nodeId,
  apiculteurDefault = 'Sophie Poirier',
  initialData = null,
  onSave,
  onCancel,
}) {
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === 'web';
  // ── Section A: Ruche info
  const [dateInspection, setDateInspection] = useState(new Date().toISOString().split('T')[0]);
  const [showDatePickerInspection, setShowDatePickerInspection] = useState(false);
  const [apiculteur, setApiculteur] = useState('');

  // ── Suivi des cadres
  const [cadresNourriture, setCadresNourriture] = useState('');
  const [cadresVides, setCadresVides] = useState('');
  const [cadresCouvain, setCadresCouvain] = useState('');
  const [remplacementCadre, setRemplacementCadre] = useState(null);
  const [quelCadre, setQuelCadre] = useState('');

  // ── Observations
  const [oeufsDuJour, setOeufsDuJour] = useState(null);
  const [cellulesRoyales, setCellulesRoyales] = useState(null);
  const [reineVue, setReineVue] = useState(null);
  const [historiqueReine, setHistoriqueReine] = useState('');
  const [reineAction, setReineAction] = useState(null);

  // ── État de santé
  const [forceColonie, setForceColonie] = useState(null);
  const [couvainRegulier, setCouvainRegulier] = useState(null);
  const [comportement, setComportement] = useState(null);

  // ── Ajout matériel
  const [nbHausses, setNbHausses] = useState('');
  const [nbCadresCorps, setNbCadresCorps] = useState('');
  const [grilleReine, setGrilleReine] = useState(null);

  // ── Nourrissement
  const [nourrissement, setNourrissement] = useState([]);

  // ── Événements
  const [essaimage, setEssaimage] = useState(null);
  const [division, setDivision] = useState(null);
  const [nouvelleRuche, setNouvelleRuche] = useState('');

  // ── Sanitaire
  const [presenceVaroa, setPresenceVaroa] = useState(null);
  const [traitement, setTraitement] = useState('');

  // ── Récolte
  const [dateRecolte, setDateRecolte] = useState('');
  const [showDatePickerRecolte, setShowDatePickerRecolte] = useState(false);
  const [nbCadresHausse, setNbCadresHausse] = useState('');

  // ── Notes libres
  const [notes, setNotes] = useState('');

  const toggleNourrissement = (item) =>
    setNourrissement(prev => prev.includes(item) ? prev.filter(i => i !== item) : [...prev, item]);

  // ── Auto-fill dates on new form open ──────────────────────────────────────
  useEffect(() => {
    const today = new Date().toISOString().split('T')[0];
    if (!dateInspection) setDateInspection(today);
    if (!dateRecolte) setDateRecolte(today);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Voice inspection hook shim for old modal ──────────────────────────────
  const {
    status,
    segments,
    currentTranscript,
    startBurst,
    stopBurst,
    applyToForm,
    clearSegments,
  } = useVoiceInspection({
      setCadresNourriture,
      setCadresVides,
      setCadresCouvain,
      setRemplacementCadre,
      setOeufsDuJour,
      setCellulesRoyales,
      setReineVue,
      setReineAction,
      setForceColonie,
      setCouvainRegulier,
      setComportement,
      setNbHausses,
      setNbCadresCorps,
      setGrilleReine,
      toggleNourrissement,
      setEssaimage,
      setDivision,
      setNouvelleRuche,
      setPresenceVaroa,
      setTraitement,
      setNbCadresHausse,
      setNotes,
    });

  const isRunning = status === 'listening';
  const currentFieldLabel = isRunning ? "En écoute... Remplissage après arrêt." : '';

  const startFlow = () => {
    clearSegments();
    startBurst();
  };

  const stopFlow = () => {
    stopBurst();
  };

  // Auto-apply segment on finish for backward compatibility
  const prevStatusRef = useRef(status);
  useEffect(() => {
    if (prevStatusRef.current === 'listening' && status === 'idle' && segments.length > 0) {
      applyToForm();
      clearSegments();
    }
    prevStatusRef.current = status;
  }, [status, segments, applyToForm, clearSegments]);

  // Pulsing animation for the mic icon while running
  const pulseAnim = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (isRunning) {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.25, duration: 600, useNativeDriver: Platform.OS !== 'web' }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 600, useNativeDriver: Platform.OS !== 'web' }),
        ])
      ).start();
    } else {
      pulseAnim.stopAnimation();
      pulseAnim.setValue(1);
    }
  }, [isRunning, pulseAnim]);

  // Sync state with initialData
  React.useEffect(() => {
    if (!visible) return;
    if (initialData) {
      setDateInspection(ensureYmdFormat(initialData.dateInspection));
      setApiculteur(initialData.apiculteurNom || apiculteurDefault);
      setCadresNourriture(String(initialData.cadres?.nourriture ?? ''));
      setCadresVides(String(initialData.cadres?.vides ?? ''));
      setCadresCouvain(String(initialData.cadres?.couvain ?? ''));
      setRemplacementCadre(initialData.cadres?.remplacement);
      setQuelCadre(initialData.cadres?.quelCadre || '');
      setOeufsDuJour(initialData.observations?.oeufsDuJour);
      setCellulesRoyales(initialData.observations?.cellulesRoyales);
      setReineVue(initialData.observations?.reineVue);
      setHistoriqueReine(initialData.observations?.historiqueReine || '');
      setReineAction(initialData.observations?.reineAction);
      setForceColonie(initialData.sante?.forceColonie);
      setCouvainRegulier(initialData.sante?.couvainRegulier);
      setComportement(initialData.sante?.comportement);
      setNbHausses(String(initialData.materiel?.nbHausses ?? ''));
      setNbCadresCorps(String(initialData.materiel?.nbCadresCorps ?? ''));
      setGrilleReine(initialData.materiel?.grilleReine);
      setNourrissement(initialData.nourrissement || []);
      setEssaimage(initialData.evenements?.essaimage);
      setDivision(initialData.evenements?.division);
      setNouvelleRuche(initialData.evenements?.nouvelleRuche || '');
      setPresenceVaroa(initialData.sanitaire?.presenceVaroa);
      setTraitement(initialData.sanitaire?.traitement || '');
      setDateRecolte(ensureYmdFormat(initialData.recolte?.dateRecolte, true));
      setNbCadresHausse(String(initialData.recolte?.nbCadresHausse ?? ''));
      setNotes(initialData.notes || '');
    } else {
      setDateInspection(ensureYmdFormat());
      setApiculteur(apiculteurDefault);
      setCadresNourriture(''); setCadresVides(''); setCadresCouvain('');
      setRemplacementCadre(null); setQuelCadre('');
      setOeufsDuJour(null); setCellulesRoyales(null); setReineVue(null);
      setHistoriqueReine(''); setReineAction(null);
      setForceColonie(null); setCouvainRegulier(null); setComportement(null);
      setNbHausses(''); setNbCadresCorps(''); setGrilleReine(null);
      setNourrissement([]);
      setEssaimage(null); setDivision(null); setNouvelleRuche('');
      setPresenceVaroa(null); setTraitement('');
      setDateRecolte(''); setNbCadresHausse('');
      setNotes('');
    }
  }, [visible, initialData]);

  const handleSave = () => {
    onSave({
      _id: initialData?._id,
      dateInspection,
      apiculteurNom: apiculteur,
      cadres: { nourriture: Number(cadresNourriture), vides: Number(cadresVides), couvain: Number(cadresCouvain), remplacement: remplacementCadre, quelCadre },
      observations: { oeufsDuJour, cellulesRoyales, reineVue, historiqueReine, reineAction },
      sante: { forceColonie, couvainRegulier, comportement },
      materiel: { nbHausses: Number(nbHausses), nbCadresCorps: Number(nbCadresCorps), grilleReine },
      nourrissement,
      evenements: { essaimage, division, nouvelleRuche },
      sanitaire: { presenceVaroa, traitement },
      recolte: { dateRecolte, nbCadresHausse: Number(nbCadresHausse) },
      notes,
    });
  };

  // ── Reusable sub-components (all use theme tokens) ──────────────────────────

  const BigYesNo = ({ value, onChange }) => (
    <View style={styles.chipRow}>
      {['Oui', 'Non'].map(opt => {
        const isActive = value === (opt === 'Oui');
        return (
          <TouchableOpacity
            key={opt}
            style={[styles.bigChip, isActive && styles.bigChipActive]}
            onPress={() => onChange(opt === 'Oui')}
          >
            <Text style={[styles.bigChipText, isActive && styles.bigChipTextActive]}>{opt}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const BigMultiOption = ({ options, selected, onSelect }) => (
    <View style={styles.chipRow}>
      {options.map(opt => {
        const isActive = selected === opt;
        return (
          <TouchableOpacity
            key={opt}
            style={[styles.bigChip, isActive && styles.bigChipActive]}
            onPress={() => onSelect(opt)}
          >
            <Text style={[styles.bigChipText, isActive && styles.bigChipTextActive]}>{opt}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const BigMultiSelect = ({ options, selected, onToggle }) => (
    <View style={[styles.chipRow, { flexWrap: 'wrap' }]}>
      {options.map(opt => {
        const isActive = selected.includes(opt);
        return (
          <TouchableOpacity
            key={opt}
            style={[styles.bigChip, isActive && styles.bigChipActive]}
            onPress={() => onToggle(opt)}
          >
            <Text style={[styles.bigChipText, isActive && styles.bigChipTextActive]}>{opt}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const BigNumberInput = ({ value, onChange, placeholder = '0' }) => (
    <TextInput
      style={styles.bigNumberInput}
      value={value}
      onChangeText={onChange}
      keyboardType="numeric"
      placeholder={placeholder}
      placeholderTextColor={Colors.onSurfaceVariant + '66'}
    />
  );

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      accessibilityViewIsModal={true}
      aria-modal="true"
    >

      <View style={[styles.modalContainer, { paddingTop: isWeb ? 0 : insets.top }]}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity style={styles.cancelBtn} onPress={onCancel}>
            <Ionicons name="close" size={s(28)} color={Colors.onSurface} />
            <Text style={styles.cancelText}>Annuler</Text>
          </TouchableOpacity>

          <Text style={styles.title}>
            {initialData ? "Modifier l'inspection" : 'Nouvelle inspection'}
          </Text>

          <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
            <Text style={styles.saveBtnText}>Enregistrer</Text>
          </TouchableOpacity>
        </View>

        {/* ── Voice Inspection Banner ─────────────────────────────────────── */}
        {isRunning ? (
          <View style={styles.voiceStatusBar}>
            <View style={styles.voiceStatusLeft}>
              <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
                <Ionicons name="mic" size={s(26)} color="#92400E" />
              </Animated.View>
              <View style={styles.voiceStatusTexts}>
                <Text style={styles.voiceFieldLabel} numberOfLines={1}>
                  {currentFieldLabel}
                </Text>
                {currentTranscript ? (
                  <Text style={styles.voiceTranscript} numberOfLines={1}>
                    {currentTranscript}
                  </Text>
                ) : (
                  <Text style={styles.voiceTranscriptMuted}>En écoute...</Text>
                )}
              </View>
            </View>
            <TouchableOpacity style={styles.voiceStopBtn} onPress={stopFlow}>
              <Ionicons name="close" size={s(18)} color="#92400E" />
              <Text style={styles.voiceStopText}>Arrêter</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={styles.voiceStartBtn} onPress={startFlow} activeOpacity={0.85}>
            <Ionicons name="mic" size={s(22)} color="#92400E" />
            <Text style={styles.voiceStartText}>Remplir par la voix</Text>
          </TouchableOpacity>
        )}

        <ScrollView contentContainerStyle={styles.form}>
          {/* Row 1 - Inspection info + Cadres */}
          <View style={styles.rowPair}>
            <View style={[styles.card, styles.halfCard]}>
              <Text style={styles.sectionTitle}>Inspection</Text>
              <Text style={styles.label}>Date d'inspection</Text>
              {isWeb ? (
                <input
                  type="date"
                  value={dateInspection}
                  onChange={(e) => setDateInspection(e.target.value)}
                  style={{
                    backgroundColor: Colors.surfaceContainerLow,
                    border: `1px solid ${Colors.surfaceContainer}`,
                    borderRadius: Radius.md,
                    padding: s(16) + 'px ' + s(20) + 'px',
                    fontSize: s(16) + 'px',
                    color: Colors.onSurface,
                    fontFamily: FontFamily.body,
                    width: '100%',
                    boxSizing: 'border-box',
                    outline: 'none',
                    marginBottom: Spacing.md
                  }}
                />
              ) : (
                <>
                  <TouchableOpacity onPress={() => setShowDatePickerInspection(true)} activeOpacity={0.8}>
                    <View pointerEvents="none">
                      <TextInput
                        style={styles.bigInput}
                        value={dateInspection}
                        placeholder="YYYY-MM-DD"
                        placeholderTextColor={Colors.onSurfaceVariant}
                        editable={false}
                      />
                    </View>
                  </TouchableOpacity>
                  {showDatePickerInspection && (
                    <DateTimePicker
                      value={dateInspection ? new Date(dateInspection) : new Date()}
                      mode="date"
                      display="default"
                      onChange={(event, selectedDate) => {
                        setShowDatePickerInspection(Platform.OS === 'ios');
                        if (selectedDate) {
                          setDateInspection(selectedDate.toISOString().split('T')[0]);
                        }
                      }}
                    />
                  )}
                </>
              )}
              <Text style={styles.label}>Apiculteur</Text>
              <TextInput style={styles.bigInput} value={apiculteur} onChangeText={setApiculteur} />
            </View>

            <View style={[styles.card, styles.halfCard]}>
              <Text style={styles.sectionTitle}>Cadres</Text>
              <View style={styles.numberRow}>
                {/* Nourriture */}
                <View style={styles.numberBlock}>
                  <Text style={styles.numberLabel}>Nourriture</Text>
                  <BigNumberInput value={cadresNourriture} onChange={setCadresNourriture} />
                </View>

                {/* Vides */}
                <View style={styles.numberBlock}>
                  <Text style={styles.numberLabel}>Vides</Text>
                  <BigNumberInput value={cadresVides} onChange={setCadresVides} />
                </View>

                {/* Couvain */}
                <View style={styles.numberBlock}>
                  <Text style={styles.numberLabel}>Couvain</Text>
                  <BigNumberInput value={cadresCouvain} onChange={setCadresCouvain} />
                </View>
              </View>
              <Text style={styles.label}>Remplacement de cadre</Text>
              <BigYesNo value={remplacementCadre} onChange={setRemplacementCadre} />
              {remplacementCadre === true && (
                <TextInput style={styles.bigInput} value={quelCadre} onChangeText={setQuelCadre}
                  placeholder="Quel cadre ?" placeholderTextColor={Colors.onSurfaceVariant + '66'} />
              )}
            </View>
          </View>

          {/* Row 2 - Observations + Santé */}
          <View style={styles.rowPair}>
            <View style={[styles.card, styles.halfCard]}>
              <Text style={styles.sectionTitle}>Observations</Text>
              {/* Œufs du jour */}
              <Text style={styles.label}>Œufs du jour</Text>
              <BigYesNo value={oeufsDuJour} onChange={setOeufsDuJour} />

              {/* Cellules royales */}
              <Text style={styles.label}>Cellules royales</Text>
              <BigYesNo value={cellulesRoyales} onChange={setCellulesRoyales} />

              {/* Reine vue */}
              <Text style={styles.label}>Reine vue</Text>
              <BigYesNo value={reineVue} onChange={setReineVue} />

              {reineVue === true && (
                <>
                  <Text style={styles.label}>Action sur la reine</Text>
                  <BigMultiOption options={['Remplacement', 'Introduction']} selected={reineAction} onSelect={setReineAction} />
                  <TextInput style={[styles.bigInput, styles.textArea]} value={historiqueReine}
                    onChangeText={setHistoriqueReine} placeholder="Historique reine..."
                    placeholderTextColor={Colors.onSurfaceVariant + '66'} multiline numberOfLines={2} />
                </>
              )}
            </View>

            <View style={[styles.card, styles.halfCard]}>
              <Text style={styles.sectionTitle}>Santé</Text>

              {/* Force de la colonie */}
              <Text style={styles.label}>Force de la colonie</Text>
              <BigMultiOption options={['Faible', 'Moyenne', 'Forte']} selected={forceColonie} onSelect={setForceColonie} />
              <Text style={styles.label}>Couvain régulier</Text>
              <BigYesNo value={couvainRegulier} onChange={setCouvainRegulier} />
              <Text style={styles.label}>Comportement</Text>
              <BigMultiOption options={['Calme', 'Agressive']} selected={comportement} onSelect={setComportement} />
            </View>
          </View>

          {/* Row 3 - Matériel + Événements & Sanitaire */}
          <View style={styles.rowPair}>
            <View style={[styles.card, styles.halfCard]}>
              <Text style={styles.sectionTitle}>Matériel</Text>
              <View style={styles.numberRow}>
                <View style={styles.numberBlock}>
                  <Text style={styles.numberLabel}>Hausses</Text>
                  <BigNumberInput value={nbHausses} onChange={setNbHausses} />
                </View>
                <View style={styles.numberBlock}>
                  <Text style={styles.numberLabel}>Cadres corps</Text>
                  <BigNumberInput value={nbCadresCorps} onChange={setNbCadresCorps} />
                </View>
              </View>
              <Text style={styles.label}>Grille à reine</Text>
              <BigYesNo value={grilleReine} onChange={setGrilleReine} />
              <Text style={styles.label}>Nourrissement</Text>
              <BigMultiSelect options={['Sirop', 'Candy', 'Hausse pleine']} selected={nourrissement} onToggle={toggleNourrissement} />
            </View>

            <View style={[styles.card, styles.halfCard]}>
              <Text style={styles.sectionTitle}>Événements</Text>
              <Text style={styles.label}>Essaimage</Text>
              <BigYesNo value={essaimage} onChange={setEssaimage} />
              <Text style={styles.label}>Division</Text>
              <BigYesNo value={division} onChange={setDivision} />
              {division === true && (
                <TextInput style={styles.bigInput} value={nouvelleRuche} onChangeText={setNouvelleRuche}
                  placeholder="N° nouvelle ruche" placeholderTextColor={Colors.onSurfaceVariant + '66'} keyboardType="numeric" />
              )}

              <Text style={[styles.sectionTitle, { marginTop: Spacing.md }]}>Sanitaire</Text>
              <Text style={styles.label}>Présence de varroa</Text>
              <BigYesNo value={presenceVaroa} onChange={setPresenceVaroa} />
              {presenceVaroa === true && (
                <TextInput style={[styles.bigInput, styles.textArea]} value={traitement}
                  onChangeText={setTraitement} placeholder="Traitement..."
                  placeholderTextColor={Colors.onSurfaceVariant + '66'} multiline numberOfLines={2} />
              )}
            </View>
          </View>

          {/* Row 4 - Récolte (full width) */}
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Récolte</Text>
            <View style={styles.numberRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Date de récolte</Text>
                {isWeb ? (
                  <input
                    type="date"
                    value={dateRecolte}
                    onChange={(e) => setDateRecolte(e.target.value)}
                    style={{
                      backgroundColor: Colors.surfaceContainerLow,
                      border: `1px solid ${Colors.surfaceContainer}`,
                      borderRadius: Radius.md,
                      padding: s(16) + 'px ' + s(20) + 'px',
                      fontSize: s(16) + 'px',
                      color: Colors.onSurface,
                      fontFamily: FontFamily.body,
                      width: '100%',
                      boxSizing: 'border-box',
                      outline: 'none',
                      marginBottom: Spacing.md
                    }}
                  />
                ) : (
                  <>
                    <TouchableOpacity onPress={() => setShowDatePickerRecolte(true)} activeOpacity={0.8}>
                      <View pointerEvents="none">
                        <TextInput
                          style={styles.bigInput}
                          value={dateRecolte}
                          placeholder="JJ-MM-AAAA"
                          placeholderTextColor={Colors.onSurfaceVariant + '66'}
                          editable={false}
                        />
                      </View>
                    </TouchableOpacity>
                    {showDatePickerRecolte && (
                      <DateTimePicker
                        value={dateRecolte ? new Date(dateRecolte) : new Date()}
                        mode="date"
                        display="default"
                        onChange={(event, selectedDate) => {
                          setShowDatePickerRecolte(Platform.OS === 'ios');
                          if (selectedDate) {
                            setDateRecolte(selectedDate.toISOString().split('T')[0]);
                          }
                        }}
                      />
                    )}
                  </>
                )}
              </View>
              <View style={styles.numberBlock}>
                <Text style={styles.numberLabel}>Cadres de hausse</Text>
                <BigNumberInput value={nbCadresHausse} onChange={setNbCadresHausse} />
              </View>
            </View>

            {/* Notes libres */}
            <Text style={styles.label}>Notes</Text>
            <View style={styles.notesRow}>
              <TextInput
                style={[styles.bigInput, styles.textArea, { flex: 1 }]}
                value={notes}
                onChangeText={setNotes}
                placeholder="Observations libres..."
                placeholderTextColor={Colors.onSurfaceVariant + '66'}
                multiline
                numberOfLines={3}
              />
            </View>
          </View>

          <View style={{ height: 60 }} />
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalContainer: { flex: 1, backgroundColor: Colors.surfaceContainerLow },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: s(Spacing.lg),
    paddingVertical: s(Spacing.sm),
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderColor: Colors.surfaceContainer,
  },
  cancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingVertical: s(10),
    paddingHorizontal: s(4),
    minHeight: s(48),
    minWidth: s(48),
  },
  cancelText: { fontFamily: FontFamily.bold, fontSize: s(16), color: Colors.onSurface },
  title: { fontFamily: FontFamily.bold, fontSize: s(20), color: Colors.onSurface },
  saveBtn: {
    backgroundColor: Colors.primary,
    paddingVertical: s(14),
    paddingHorizontal: s(Spacing.lg),
    borderRadius: Radius.md,
    minHeight: s(48),
    minWidth: s(48),
    justifyContent: 'center',
    alignItems: 'center',
  },
  saveBtnText: { color: Colors.onPrimary, fontFamily: FontFamily.bold, fontSize: s(16) },

  form: { padding: s(Spacing.md), gap: s(Spacing.sm) },
  rowPair: { flexDirection: 'row', gap: s(Spacing.sm) },
  halfCard: { flex: 1 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    padding: s(Spacing.md),
    gap: s(6),
    borderWidth: 1,
    borderColor: Colors.surfaceContainer,
  },
  sectionTitle: {
    fontFamily: FontFamily.bold,
    fontSize: s(18),
    color: Colors.onSurface,
    marginBottom: s(4),
  },
  label: {
    fontFamily: FontFamily.body,
    fontSize: s(15),
    color: Colors.onSurfaceVariant,
    marginTop: s(Spacing.sm),
  },
  bigInput: {
    marginTop: s(Spacing.sm),
    borderWidth: 1,
    borderColor: Colors.surfaceContainer,
    borderRadius: Radius.md,
    paddingHorizontal: s(14),
    height: s(56),
    fontFamily: FontFamily.bold,
    fontSize: s(16),
    color: Colors.onSurface,
    backgroundColor: Colors.surfaceContainerLow,
  },
  textArea: { height: s(80), textAlignVertical: 'top', paddingTop: s(12) },
  notesRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: s(Spacing.sm),
    marginTop: s(Spacing.sm),
  },
  numberRow: { flexDirection: 'row', gap: s(10), marginTop: s(Spacing.sm), flexWrap: 'wrap' },
  numberBlock: { alignItems: 'center' },
  numberLabel: {
    fontFamily: FontFamily.body,
    fontSize: s(13),
    color: Colors.onSurfaceVariant,
    textAlign: 'center',
    marginBottom: s(4),
  },
  bigNumberInput: {
    width: s(90),
    height: s(68),
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: Colors.surfaceContainer,
    textAlign: 'center',
    fontSize: s(26),
    fontFamily: FontFamily.bold,
    color: Colors.onSurface,
    minHeight: s(48),
  },
  chipRow: { flexDirection: 'row', gap: s(10), marginTop: s(Spacing.sm), flexWrap: 'wrap' },
  bigChip: {
    height: s(56),
    paddingHorizontal: s(22),
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceContainer,
    justifyContent: 'center',
    alignItems: 'center',
    minWidth: s(48),
  },
  bigChipActive: { backgroundColor: Colors.primary },
  bigChipText: { fontFamily: FontFamily.bold, fontSize: s(15), color: Colors.onSurfaceVariant },
  bigChipTextActive: { color: Colors.onPrimary },

  // ── Voice Banner ────────────────────────────────────────────────────────
  voiceStartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(10),
    backgroundColor: '#FEF3C7',           // Amber-100
    borderBottomWidth: 1,
    borderBottomColor: '#FDE68A',         // Amber-200
    paddingVertical: s(14),
    paddingHorizontal: s(Spacing.lg),
    minHeight: s(52),
  },
  voiceStartText: {
    fontFamily: FontFamily.bold,
    fontSize: s(15),
    color: '#92400E',                     // Amber-800
  },
  voiceStatusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FDE68A',           // Amber-200
    borderBottomWidth: 1,
    borderBottomColor: '#F59E0B',         // Amber-400
    paddingHorizontal: s(Spacing.lg),
    paddingVertical: s(10),
    minHeight: s(64),
    // Elevation / shadow for the floating bar feel
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 4,
  },
  voiceStatusLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
  },
  voiceStatusTexts: {
    flex: 1,
  },
  voiceFieldLabel: {
    fontFamily: FontFamily.bold,
    fontSize: s(16),
    color: '#78350F',                     // Amber-900
  },
  voiceTranscript: {
    fontFamily: FontFamily.body,
    fontSize: s(13),
    color: '#92400E',
    marginTop: s(2),
  },
  voiceTranscriptMuted: {
    fontFamily: FontFamily.body,
    fontSize: s(13),
    color: '#B45309',
    fontStyle: 'italic',
    marginTop: s(2),
  },
  voiceStopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: Radius.md,
    paddingVertical: s(8),
    paddingHorizontal: s(14),
    minHeight: s(44),
    minWidth: s(44),
    justifyContent: 'center',
  },
  voiceStopText: {
    fontFamily: FontFamily.bold,
    fontSize: s(13),
    color: '#92400E',
  },
});

InterventionFormModal.propTypes = {
  nodeId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  apiculteurDefault: PropTypes.string,
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
};
