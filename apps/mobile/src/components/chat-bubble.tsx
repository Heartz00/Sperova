import { StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/constants/theme";

export function ChatBubble({ from, text }: { from: "bot" | "user"; text: string }) {
  const theme = useTheme();
  const isBot = from === "bot";

  return (
    <View style={[styles.row, { justifyContent: isBot ? "flex-start" : "flex-end" }]}>
      <View
        style={[
          styles.bubble,
          isBot
            ? { backgroundColor: theme.backgroundElement, borderWidth: 1, borderColor: theme.rule }
            : { backgroundColor: theme.accent },
        ]}
      >
        <ThemedText themeColor={isBot ? "text" : undefined} style={!isBot && styles.userText}>
          {text}
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", marginVertical: Spacing.one },
  bubble: {
    maxWidth: "82%",
    borderRadius: 16,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  userText: { color: "#ffffff" },
});
