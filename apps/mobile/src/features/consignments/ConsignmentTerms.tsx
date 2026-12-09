import { Text, View } from 'react-native';
import { FormSection } from '../../components/forms/FormSection';
import { useTheme } from '../../theme/useFeatureTheme';
import { Field } from '../shared/Field';

export function ConsignmentTerms({
  terms,
  version,
  onTermsChange,
  onVersionChange,
}: {
  terms: string;
  version: string;
  onTermsChange: (value: string) => void;
  onVersionChange: (value: string) => void;
}) {
  const { colors } = useTheme();
  return (
    <View>
      <Text style={{ color: colors.text, fontSize: 20, fontWeight: '600', marginBottom: 8 }}>
        Conditions convenues
      </Text>
      <Text style={{ color: colors.secondary, fontSize: 14, lineHeight: 20, marginBottom: 20 }}>
        Collez ou saisissez le texte convenu avec le déposant. Il figurera dans le contrat à signer.
      </Text>
      <Field
        label="Conditions du contrat (obligatoire)"
        value={terms}
        onChangeText={onTermsChange}
        multiline
        maxLength={10000}
      />
      <Field
        label="Version des conditions (obligatoire)"
        value={version}
        onChangeText={onVersionChange}
      />
      <FormSection
        title="Aide à la rédaction"
        summary="Points à prévoir et fonctionnement des commissions"
      >
        <Text style={{ color: colors.secondary, fontSize: 14, lineHeight: 22 }}>
          Précisez la propriété, la durée du dépôt, les modalités et délais de versement, la
          restitution et la garde des articles.
          {'\n\n'}La commission est déduite du prix effectivement vendu. Aucun frais supplémentaire
          n’est ajouté par l’application. Une remise sous le prix convenu exige un nouvel accord.
          {'\n\n'}Aucune clause juridique ni aucun régime TVA n’est appliqué automatiquement.
        </Text>
      </FormSection>
    </View>
  );
}
