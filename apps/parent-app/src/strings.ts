export type Lang = "en" | "gu" | "hi";

export const strings: Record<Lang, Record<string, string>> = {
  en: {
    helpButton: "HELP ME",
    helpSubtitle: "Tap the button and your child will help you",
    connecting: "Calling for help...",
    connected: "Connected! Your child can see your screen.",
    endCall: "END CALL",
    stepOf: "Step",
    of: "of",
    wizardTitle: "Follow the steps",
  },
  gu: {
    helpButton: "મદદ કરો",
    helpSubtitle: "બટન દબાવો, તમારું બાળક મદદ કરશે",
    connecting: "મદદ માટે કૉલ કરી રહ્યા છીએ...",
    connected: "જોડાઈ ગયું! તમારું બાળક તમારી સ્ક્રીન જોઈ શકે છે.",
    endCall: "કૉલ સમાપ્ત કરો",
    stepOf: "પગલું",
    of: "નું",
    wizardTitle: "પગલાં અનુસરો",
  },
  hi: {
    helpButton: "मदद चाहिए",
    helpSubtitle: "बटन दबाएं, आपका बच्चा मदद करेगा",
    connecting: "मदद के लिए कॉल कर रहे हैं...",
    connected: "जुड़ गए! आपका बच्चा आपकी स्क्रीन देख सकता है।",
    endCall: "कॉल समाप्त करें",
    stepOf: "चरण",
    of: "का",
    wizardTitle: "चरणों का पालन करें",
  },
};
