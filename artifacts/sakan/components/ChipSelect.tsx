import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useColors } from '@/hooks/useColors';

/**
 * "Chips": rows of small rounded buttons to choose from.
 *   ChipSelect      → choose ONE   (e.g. Furnished: yes / partial / no)
 *   ChipMultiSelect → choose MANY  (e.g. Amenities: AC, heating, kitchen...)
 */

export type ChipOption<T> = { value: T; label: string };

// One chip (highlighted when selected).
function Chip({
  label,
  selected,
  onPress,
  testID,
  multiple,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
  multiple: boolean;
}) {
  const colors = useColors();
  return (
    <Pressable
      testID={testID}
      accessibilityRole={multiple ? 'checkbox' : 'radio'}
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? colors.primary : colors.card,
          borderColor: selected ? colors.primary : colors.border,
        },
      ]}
    >
      <Text style={[styles.text, { color: selected ? colors.primaryForeground : colors.cardForeground }]}>{label}</Text>
    </Pressable>
  );
}

/** One choice. With `allowNone`, tapping the selected chip clears it. */
export function ChipSelect<T extends string | number>({
  options,
  value,
  onChange,
  allowNone = false,
  testID,
}: {
  options: ChipOption<T>[];
  value: T | null | undefined;
  onChange: (value: T | null) => void;
  allowNone?: boolean;
  testID?: string;
}) {
  return (
    <View style={styles.wrap}>
      {options.map((option) => (
        <Chip
          key={String(option.value)}
          testID={testID ? `${testID}-${option.value}` : undefined}
          label={option.label}
          selected={option.value === value}
          multiple={false}
          onPress={() => onChange(allowNone && option.value === value ? null : option.value)}
        />
      ))}
    </View>
  );
}

/** Any number of choices. */
export function ChipMultiSelect<T extends string | number>({
  options,
  values,
  onChange,
  testID,
}: {
  options: ChipOption<T>[];
  values: T[];
  onChange: (values: T[]) => void;
  testID?: string;
}) {
  return (
    <View style={styles.wrap}>
      {options.map((option) => {
        const selected = values.includes(option.value);
        return (
          <Chip
            key={String(option.value)}
            testID={testID ? `${testID}-${option.value}` : undefined}
            label={option.label}
            selected={selected}
            multiple
            onPress={() =>
              onChange(selected ? values.filter((v) => v !== option.value) : [...values, option.value])
            }
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 38, paddingHorizontal: 13, borderWidth: 1, borderRadius: 19, justifyContent: 'center' },
  text: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
});
