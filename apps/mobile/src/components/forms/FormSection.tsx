import { useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ChevronDown, ChevronRight } from 'lucide-react-native';
import { useTheme } from '../../theme/useFeatureTheme';

/** Optional form fields keep their parent-owned values when the section is closed. */
export function FormSection({
  title,
  summary,
  children,
}: {
  title: string;
  summary: string;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const { colors } = useTheme();
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 16,
        paddingHorizontal: 14,
        marginTop: 12,
        backgroundColor: colors.surface,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${title}. ${summary}`}
        onPress={() => setExpanded((value) => !value)}
        style={{
          minHeight: 60,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingVertical: 12,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>{title}</Text>
          <Text style={{ color: colors.secondary, fontSize: 13, lineHeight: 18, marginTop: 3 }}>
            {summary}
          </Text>
        </View>
        <Chevron size={20} color={colors.secondary} />
      </Pressable>
      {expanded && <View style={{ paddingBottom: 8 }}>{children}</View>}
    </View>
  );
}
