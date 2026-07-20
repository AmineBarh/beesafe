import React from 'react';
import { View, StyleSheet } from 'react-native';
import SectionCard from '../ui/SectionCard';
import { Spacing } from '../../src/theme';

/**
 * InspectionGrid - renders the lastIntervention data as a 2-column grid
 * of SectionCard components. Fully derived from a single `intervention` prop.
 *
 * @param {object} intervention - The lastIntervention object from the API
 */
export default function InspectionGrid({ intervention }) {
  if (!intervention) return null;

  const sections = [
    {
      title: 'Suivi des cadres',
      rows: [
        { label: 'Cadres de nourriture', value: intervention.cadres?.nourriture ?? 0 },
        { label: 'Cadres vides', value: intervention.cadres?.vides ?? 0 },
        { label: 'Cadres de couvain', value: intervention.cadres?.couvain ?? 0 },
        { label: 'Remplacement de cadre', value: intervention.cadres?.remplacement ? 'Oui' : 'Non' },
      ],
    },
    {
      title: 'Observations',
      rows: [
        { label: 'Œufs du jour', value: intervention.observations?.oeufsDuJour ? 'Oui' : 'Non' },
        { label: 'Cellules royales', value: intervention.observations?.cellulesRoyales ? 'Oui' : 'Non' },
        { label: 'Reine vue', value: intervention.observations?.reineVue ? 'Oui' : 'Non' },
        { label: 'Action reine', value: intervention.observations?.reineAction || 'Aucune' },
      ],
    },
    {
      title: 'État de santé',
      rows: [
        { label: 'Force colonie', value: intervention.sante?.forceColonie || 'Non spécifié' },
        { label: 'Couvain régulier', value: intervention.sante?.couvainRegulier ? 'Oui' : 'Non' },
        { label: 'Comportement', value: intervention.sante?.comportement || 'Calme' },
        { label: 'Varroa', value: intervention.sanitaire?.presenceVaroa ? 'Détecté' : 'Non détecté' },
      ],
    },
    {
      title: 'Matériel & Événements',
      rows: [
        { label: 'Nombre de hausses', value: intervention.materiel?.nbHausses ?? 0 },
        { label: 'Grille à reine', value: intervention.materiel?.grilleReine ? 'Oui' : 'Non' },
        { label: 'Essaimage', value: intervention.evenements?.essaimage ? 'Oui' : 'Non' },
        { label: 'Division', value: intervention.evenements?.division ? 'Oui' : 'Non' },
      ],
    },
    {
      title: 'Production & Nourrissement',
      rows: [
        { label: 'Récolte (cadres)', value: intervention.recolte?.nbCadresHausse ?? 0 },
        {
          label: 'Nourrissement',
          value: Array.isArray(intervention.nourrissement)
            ? intervention.nourrissement.join(', ') || 'Aucun'
            : intervention.nourrissement || 'Aucun',
        },
        { label: 'Traitement', value: intervention.sanitaire?.traitement || 'Aucun' },
        { label: 'Notes', value: intervention.notes || 'Pas de notes' },
      ],
    },
  ];

  const leftCol = [sections[0], sections[2], sections[4]];
  const rightCol = [sections[1], sections[3]];

  return (
    <View style={styles.gridRow}>
      <View style={styles.gridColumn}>
        {leftCol.map((s) => (
          <SectionCard key={s.title} title={s.title} rows={s.rows} />
        ))}
      </View>
      <View style={styles.gridColumn}>
        {rightCol.map((s) => (
          <SectionCard key={s.title} title={s.title} rows={s.rows} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  gridRow: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  gridColumn: {
    flex: 1,
    gap: Spacing.md,
  },
});
