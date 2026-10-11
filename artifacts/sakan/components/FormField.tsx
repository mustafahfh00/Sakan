import { Feather } from '@expo/vector-icons';
import {
  useState,
  type ReactNode,
} from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
} from 'react-native';
import { useColors } from '@/hooks/useColors';

type FormFieldProps = TextInputProps & {
  label: string;
  icon?: React.ComponentProps<typeof Feather>['name'];
  error?: string;
  rightAccessory?: ReactNode;
  inputStyle?: StyleProp<TextStyle>;
};

/** A text input with its label above and a red error message below (used in every form). */
export function FormField({
  label,
  icon,
  error,
  rightAccessory,
  inputStyle,
  onFocus,
  onBlur,
  ...inputProps
}: FormFieldProps) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.cardForeground }]}>{label}</Text>
      <View
        style={[
          styles.inputWrap,
          {
            backgroundColor: colors.card,
            borderColor: error
              ? colors.destructive
              : focused
                ? colors.primary
                : colors.input,
            borderRadius: colors.radius + 5,
          },
        ]}
      >
        {icon ? (
          <Feather
            name={icon}
            size={17}
            color={focused ? colors.primary : colors.mutedForeground}
          />
        ) : null}
        <TextInput
          {...inputProps}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          placeholderTextColor={colors.mutedForeground}
          style={[
            styles.input,
            { color: colors.foreground },
            inputStyle,
          ]}
          accessibilityLabel={label}
        />
        {rightAccessory}
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 7 },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  inputWrap: {
    minHeight: 54,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 15,
  },
  input: {
    flex: 1,
    paddingVertical: 13,
    fontFamily: 'Inter_400Regular',
    fontSize: 15,
    minHeight: 52,
  },
  error: { fontFamily: 'Inter_400Regular', fontSize: 12, marginLeft: 2 },
});
