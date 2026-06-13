# 🌙 SleepWise — AI Sleep Reminder

A minimal, open-source iOS/Android app that reminds you to sleep at a scheduled time and generates a **personalized bedtime message using [Claude AI](https://www.anthropic.com/claude)**.

[![Built with Claude](https://img.shields.io/badge/Built%20with-Claude%20AI-orange)](https://www.anthropic.com/claude)
[![Expo](https://img.shields.io/badge/Expo-SDK%2056-blue)](https://expo.dev)
[![License: MIT](https://img.shields.io/badge/License-MIT-green)](LICENSE)

## Features

- **Daily sleep reminder** — local notification at your chosen bedtime
- **Wake time tracker** — see your total sleep duration at a glance
- **AI bedtime message** — Claude (claude-haiku-4-5) writes a calming, personalized 2-sentence message every night based on your sleep schedule
- **Dark mode UI** — easy on the eyes at night
- **No account required** — all settings stored locally on device, privacy-first

## How Claude Powers This App

Each night at bedtime, the app calls the **Anthropic Claude API** with your sleep/wake times and generates a unique, soothing message — no two nights are the same.

```
Prompt: "Write a warm, calming 2-sentence bedtime reminder for someone
sleeping at 23:00 and waking at 07:00 (8h 0m). Be encouraging and soothing."

Claude: "Your body has done so much for you today — let it rest and restore
itself through eight hours of peaceful sleep. Tomorrow holds new possibilities,
and they'll be brighter after a full night of rest."
```

Falls back to built-in messages if no API key is provided.

## Tech Stack

- [Expo](https://expo.dev) SDK 56 (React Native)
- [expo-notifications](https://docs.expo.dev/versions/latest/sdk/notifications/) — local push notifications
- [Anthropic Claude API](https://docs.anthropic.com) (`claude-haiku-4-5`) — AI-generated bedtime messages
- AsyncStorage — local settings persistence

## Getting Started

### Prerequisites

- Node.js 18+
- [Expo Go](https://expo.dev/go) app on your phone (for preview)

### Run locally

```bash
git clone https://github.com/puadion-sudo/sleepwise  
cd sleepwise
npm install

# Optional: add your Claude API key for AI messages
cp .env.example .env
# Edit .env and set EXPO_PUBLIC_CLAUDE_API_KEY=your_key_here

npx expo start
```

Scan the QR code with Expo Go on your phone.

### Build for iOS / Android

```bash
npm install -g eas-cli
eas build --platform ios    # or --platform android
```

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `EXPO_PUBLIC_CLAUDE_API_KEY` | Optional | Enables AI bedtime messages via Anthropic Claude API. Without it, the app uses built-in fallback messages. |

Get a free Claude API key at [console.anthropic.com](https://console.anthropic.com).

## Contributing

PRs welcome. Open an issue for bugs or feature requests.

## License

MIT
