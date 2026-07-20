import React, { useState } from 'react';
import {
  View, Text, TextInput, ScrollView, TouchableOpacity,
  StyleSheet, Modal, Platform, useWindowDimensions
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, Feather } from '@expo/vector-icons';
import PropTypes from 'prop-types';
import { s } from '../../src/utils/scaling';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Colors, FontFamily, Radius, Spacing } from '../../src/theme';

export default function RucheFormModal({ visible, ruchers, presetRucherId, onSave, onCancel }) {
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === 'web';
  const [nom, setNom] = useState('');
  const [rucherId, setRucherId] = useState(presetRucherId || '');
  const [mainType, setMainType] = useState('Dadant'); // Dadant, Ruchette, Autre
  const [nbCadres, setNbCadres] = useState('10');
  const [typeEssaim, setTypeEssaim] = useState('');
  const [dateCreation, setDateCreation] = useState(new Date().toISOString().split('T')[0]);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [reineRace, setReineRace] = useState('Buckfast');
  const [reineAnnee, setReineAnnee] = useState(new Date().getFullYear().toString());
  const [nodeId, setNodeId] = useState('');

  const getQueenColor = (yearStr) => {
    const year = Number(yearStr);
    if (!year) return '#FFFFFF'; // Fallback
    const lastDigit = year % 10;
    if (lastDigit === 1 || lastDigit === 6) return 'Blanc (#FFFFFF)';
    if (lastDigit === 2 || lastDigit === 7) return 'Jaune (#FFEB3B)';
    if (lastDigit === 3 || lastDigit === 8) return 'Rouge (#F44336)';
    if (lastDigit === 4 || lastDigit === 9) return 'Vert (#4CAF50)';
    if (lastDigit === 5 || lastDigit === 0) return 'Bleu (#2196F3)';
    return '#FFFFFF';
  };

  const handleSave = () => {
    let finalType = mainType;
    if (mainType === 'Dadant') finalType = `Ruche DADANT ${nbCadres} cadres`;
    else if (mainType === 'Ruchette') finalType = `Ruchette ${nbCadres} cadres`;

    onSave({
      nom,
      rucherId: rucherId || undefined,
      typeRuche: finalType,
      typeEssaim,
      createdAt: dateCreation,
      reine: {
        race: reineRace,
        marquageCouleur: getQueenColor(reineAnnee),
        anneeMarquage: Number(reineAnnee) || new Date().getFullYear()
      },
      nodeId: nodeId ? Number(nodeId) : undefined
    });
  };

  const renderOption = (label, value, currentValue, setter, customKey) => (
    <TouchableOpacity
      key={customKey || value}
      style={[styles.btnOption, currentValue === value && styles.btnOptionActive]}
      onPress={() => setter(value)}
      activeOpacity={0.7}
    >
      <Text style={[styles.btnOptionText, currentValue === value && styles.btnOptionTextActive]}>
        {label}
      </Text>
    </TouchableOpacity>
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      accessibilityViewIsModal={true}
      aria-modal="true"
    >
      <View style={[styles.container, { paddingTop: isWeb ? 0 : insets.top }]}>
        {/* Modern Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={onCancel} style={styles.closeBtn} activeOpacity={0.7}>
            <Ionicons name="close" size={24} color={Colors.onSurface} />
          </TouchableOpacity>
          <Text style={styles.title}>Ajouter une Ruche</Text>
          <TouchableOpacity
            onPress={handleSave}
            style={[styles.saveBtn, !nom && styles.saveBtnDisabled]}
            disabled={!nom}
            activeOpacity={0.8}
          >
            <Text style={styles.saveBtnText}>Enregistrer</Text>
          </TouchableOpacity>
        </View>

        <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
          <View style={styles.grid}>
            {/* Column 1: Core Data */}
            <View style={styles.column}>
              <View style={styles.card}>
                <View style={styles.cardHeader}>
                  <Feather name="box" size={18} color={Colors.primary} />
                  <Text style={styles.sectionTitle}>1. CONFIGURATION RUCHE</Text>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Nom de la ruche *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ex: Connectée A1"
                    placeholderTextColor={Colors.onSurfaceVariant + '66'}
                    value={nom}
                    onChangeText={setNom}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Date d'installation</Text>
                  {isWeb ? (
                    <input
                      type="date"
                      value={dateCreation}
                      onChange={(e) => setDateCreation(e.target.value)}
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
                        outline: 'none'
                      }}
                    />
                  ) : (
                    <>
                      <TouchableOpacity onPress={() => setShowDatePicker(true)} activeOpacity={0.8}>
                        <View pointerEvents="none">
                          <TextInput
                            style={styles.input}
                            value={dateCreation}
                            placeholder="YYYY-MM-DD"
                            placeholderTextColor={Colors.onSurfaceVariant}
                            editable={false}
                          />
                        </View>
                      </TouchableOpacity>
                      {showDatePicker && (
                        <DateTimePicker
                          value={dateCreation ? new Date(dateCreation) : new Date()}
                          mode="date"
                          display="default"
                          onChange={(event, selectedDate) => {
                            setShowDatePicker(Platform.OS === 'ios');
                            if (selectedDate) {
                              setDateCreation(selectedDate.toISOString().split('T')[0]);
                            }
                          }}
                        />
                      )}
                    </>
                  )}
                </View>

                {!presetRucherId && (
                  <View style={styles.fieldGroup}>
                    <Text style={styles.label}>Assigner à un Rucher *</Text>
                    <View style={styles.btnGroup}>
                      {ruchers.length > 0 ? (
                        ruchers.map(r => renderOption(r.nom, r._id, rucherId, setRucherId, r._id))
                      ) : (
                        <Text style={styles.helpText}>Aucun rucher disponible.</Text>
                      )}
                    </View>
                  </View>
                )}

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Format de Ruche</Text>
                  <View style={styles.btnGroup}>
                    {renderOption('DADANT', 'Dadant', mainType, (val) => {
                      setMainType(val);
                      setNbCadres('10');
                    })}
                    {renderOption('Ruchette', 'Ruchette', mainType, (val) => {
                      setMainType(val);
                      setNbCadres('6');
                    })}
                    {renderOption('Autre', 'Autre', mainType, setMainType)}
                  </View>
                </View>

                {(mainType === 'Dadant' || mainType === 'Ruchette') && (
                  <View style={styles.fieldGroup}>
                    <Text style={styles.label}>Nombre de cadres</Text>
                    <View style={styles.btnGroup}>
                      {mainType === 'Dadant' ? (
                        ['10', '12'].map(num => renderOption(`${num} cadres`, num, nbCadres, setNbCadres, num))
                      ) : (
                        ['5', '6'].map(num => renderOption(`${num} cadres`, num, nbCadres, setNbCadres, num))
                      )}
                    </View>
                  </View>
                )}

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Type d'Essaim</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ex: Division, Cueilli..."
                    placeholderTextColor={Colors.onSurfaceVariant + '66'}
                    value={typeEssaim}
                    onChangeText={setTypeEssaim}
                  />
                </View>
              </View>
            </View>

            {/* Column 2: Queen & Sensors */}
            <View style={styles.column}>
              <View style={styles.card}>
                <View style={styles.cardHeader}>
                  <Feather name="activity" size={18} color={Colors.primary} />
                  <Text style={styles.sectionTitle}>2. REINE & GÉNÉTIQUE</Text>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Race de la reine</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Buckfast, Caucasienne..."
                    placeholderTextColor={Colors.onSurfaceVariant + '66'}
                    value={reineRace}
                    onChangeText={setReineRace}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Année de naissance</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="2024"
                    keyboardType="numeric"
                    value={reineAnnee}
                    onChangeText={setReineAnnee}
                  />
                  <View style={styles.tipBox}>
                    <Feather name="info" size={14} color={Colors.onSurfaceVariant} />
                    <Text style={styles.helpText}>Marquage auto: {getQueenColor(reineAnnee)}</Text>
                  </View>
                </View>
              </View>

              <View style={styles.card}>
                <View style={styles.cardHeader}>
                  <Feather name="cpu" size={18} color={Colors.primary} />
                  <Text style={styles.sectionTitle}>3. CONNECTIVITÉ</Text>
                </View>
                <Text style={styles.helpText}>
                  Identifiant unique du capteur installé dans la ruche.
                </Text>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Node ID (LoRa)</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ex: 12"
                    keyboardType="numeric"
                    value={nodeId}
                    onChangeText={setNodeId}
                  />
                </View>
              </View>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

RucheFormModal.propTypes = {
  visible: PropTypes.bool.isRequired,
  ruchers: PropTypes.array.isRequired,
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
};

const isWeb = Platform.OS === 'web';

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: s(Spacing.sm),
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.surfaceContainer,
  },
  closeBtn: { padding: s(8), backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.full },
  title: { fontSize: s(20), fontFamily: FontFamily.bold, color: Colors.onSurface },
  saveBtn: {
    backgroundColor: Colors.primary,
    paddingHorizontal: s(24),
    paddingVertical: s(12),
    borderRadius: Radius.full,
  },
  saveBtnDisabled: { backgroundColor: Colors.surfaceContainer, opacity: 0.5 },
  saveBtnText: { color: Colors.onPrimary, fontFamily: FontFamily.bold, fontSize: s(16) },

  scrollView: { flex: 1 },
  scrollContent: { padding: s(Spacing.lg), alignItems: isWeb ? 'center' : 'stretch' },
  grid: {
    flexDirection: isWeb ? 'row' : 'column',
    flexWrap: 'wrap',
    gap: s(24),
    maxWidth: s(1100),
    width: '100%',
  },
  column: { flex: 1, minWidth: isWeb ? s(400) : '100%', gap: s(24) },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    padding: s(24),
    borderWidth: 1,
    borderColor: Colors.surfaceContainer,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: s(10), marginBottom: s(20) },
  sectionTitle: { fontSize: s(13), fontFamily: FontFamily.bold, color: Colors.onSurfaceVariant, letterSpacing: 1 },
  helpText: { fontSize: s(13), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant, lineHeight: s(18) },
  label: { fontSize: s(14), fontFamily: FontFamily.bold, color: Colors.onSurface, marginBottom: s(8), marginTop: s(4) },
  fieldGroup: { marginBottom: s(16) },
  input: {
    backgroundColor: Colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: Colors.surfaceContainer,
    borderRadius: Radius.md,
    paddingHorizontal: s(20),
    height: s(56),
    fontSize: s(16),
    fontFamily: FontFamily.body,
    color: Colors.onSurface,
  },
  btnGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: s(10), marginTop: s(4) },
  btnOption: {
    paddingHorizontal: s(16),
    paddingVertical: s(10),
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: Colors.surfaceContainer,
  },
  btnOptionActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  btnOptionText: { fontSize: s(14), fontFamily: FontFamily.bold, color: Colors.onSurfaceVariant },
  btnOptionTextActive: { color: Colors.onPrimary },
  tipBox: { flexDirection: 'row', alignItems: 'center', gap: s(6), marginTop: s(8) },
});
