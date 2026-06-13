import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Switch,
  Alert, ScrollView, ActivityIndicator, SafeAreaView,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';

// ── Config ────────────────────────────────────────────────────────────────────
const CLAUDE_API_KEY = process.env.EXPO_PUBLIC_CLAUDE_API_KEY ?? '';
const STORAGE_KEY    = '@sleepwise:settings';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

// ── Types ─────────────────────────────────────────────────────────────────────
interface Settings {
  hour: number;
  minute: number;
  enabled: boolean;
  wakeHour: number;
  wakeMinute: number;
}

const DEFAULT: Settings = { hour: 23, minute: 0, enabled: false, wakeHour: 7, wakeMinute: 0 };

// ── Helpers ───────────────────────────────────────────────────────────────────
function pad(n: number) { return String(n).padStart(2, '0'); }
function fmt(h: number, m: number) { return `${pad(h)}:${pad(m)}`; }

async function requestPermissions(): Promise<boolean> {
  if (!Device.isDevice) return false;
  const { status: existing } = await Notifications.getPermissionsAsync();
  if (existing === 'granted') return true;
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

async function scheduleReminder(hour: number, minute: number) {
  await Notifications.cancelAllScheduledNotificationsAsync();
  await Notifications.scheduleNotificationAsync({
    content: {
      title: '🌙 Time to sleep',
      body: 'Put down your phone — tomorrow will be better with rest.',
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
    },
  });
}

async function fetchClaudeMessage(
  bedHour: number, bedMin: number,
  wakeHour: number, wakeMin: number,
): Promise<string> {
  if (!CLAUDE_API_KEY) return sampleMessage(bedHour, bedMin, wakeHour, wakeMin);

  const sleepMins = ((wakeHour * 60 + wakeMin) - (bedHour * 60 + bedMin) + 1440) % 1440;
  const h = Math.floor(sleepMins / 60);
  const m = sleepMins % 60;
  const prompt =
    `Write a warm, calming 2-sentence bedtime reminder for someone sleeping at ` +
    `${fmt(bedHour, bedMin)} and waking at ${fmt(wakeHour, wakeMin)} (${h}h ${m}m). ` +
    `Be encouraging and soothing. No markdown.`;

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': CLAUDE_API_KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 120,
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  const data = await res.json();
  return data?.content?.[0]?.text ?? sampleMessage(bedHour, bedMin, wakeHour, wakeMin);
}

function sampleMessage(bh: number, bm: number, wh: number, wm: number): string {
  const msgs = [
    `It's ${fmt(bh, bm)} — time to rest. Wake at ${fmt(wh, wm)} refreshed and ready.`,
    `Your body heals while you sleep. Close your eyes at ${fmt(bh, bm)} and rise strong.`,
    `Good night. ${fmt(wh, wm)} comes sooner than you think — sleep well.`,
  ];
  return msgs[new Date().getMinutes() % msgs.length];
}

// ── Time Picker ───────────────────────────────────────────────────────────────
function TimePicker({ hour, minute, onChange, label }: {
  hour: number; minute: number;
  onChange: (h: number, m: number) => void;
  label: string;
}) {
  return (
    <View style={tp.wrap}>
      <Text style={tp.label}>{label}</Text>
      <View style={tp.row}>
        <View style={tp.unit}>
          <TouchableOpacity onPress={() => onChange((hour + 1) % 24, minute)} style={tp.btn}>
            <Text style={tp.arr}>▲</Text>
          </TouchableOpacity>
          <Text style={tp.digit}>{pad(hour)}</Text>
          <TouchableOpacity onPress={() => onChange((hour + 23) % 24, minute)} style={tp.btn}>
            <Text style={tp.arr}>▼</Text>
          </TouchableOpacity>
        </View>
        <Text style={tp.colon}>:</Text>
        <View style={tp.unit}>
          <TouchableOpacity onPress={() => onChange(hour, (minute + 5) % 60)} style={tp.btn}>
            <Text style={tp.arr}>▲</Text>
          </TouchableOpacity>
          <Text style={tp.digit}>{pad(minute)}</Text>
          <TouchableOpacity onPress={() => onChange(hour, (minute + 55) % 60)} style={tp.btn}>
            <Text style={tp.arr}>▼</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const tp = StyleSheet.create({
  wrap:  { alignItems: 'center' },
  label: { color: '#9ca3af', fontSize: 12, letterSpacing: 1, marginBottom: 8, textTransform: 'uppercase' },
  row:   { flexDirection: 'row', alignItems: 'center' },
  unit:  { alignItems: 'center', width: 64 },
  btn:   { paddingVertical: 8, paddingHorizontal: 16 },
  arr:   { color: '#7c3aed', fontSize: 18 },
  digit: { color: '#fff', fontSize: 48, fontWeight: '200', letterSpacing: -1 },
  colon: { color: '#fff', fontSize: 48, fontWeight: '200', marginBottom: 4, paddingHorizontal: 4 },
});

// ── Main App ──────────────────────────────────────────────────────────────────
export default function App() {
  const [settings, setSettings] = useState<Settings>(DEFAULT);
  const [msg, setMsg]           = useState('');
  const [loadingMsg, setLoading] = useState(false);
  const [saved, setSaved]       = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then(raw => {
      if (raw) setSettings(JSON.parse(raw));
    });
  }, []);

  const save = useCallback(async (s: Settings) => {
    setSettings(s);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    if (s.enabled) {
      const ok = await requestPermissions();
      if (!ok) {
        Alert.alert('Permission needed', 'Please allow notifications in Settings.');
        return;
      }
      await scheduleReminder(s.hour, s.minute);
    } else {
      await Notifications.cancelAllScheduledNotificationsAsync();
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }, []);

  const sleepMins  = ((settings.wakeHour * 60 + settings.wakeMinute) - (settings.hour * 60 + settings.minute) + 1440) % 1440;
  const sleepLabel = `${Math.floor(sleepMins / 60)}h ${sleepMins % 60}m`;

  const getMsg = async () => {
    setLoading(true);
    setMsg('');
    try {
      const text = await fetchClaudeMessage(
        settings.hour, settings.minute,
        settings.wakeHour, settings.wakeMinute,
      );
      setMsg(text);
    } catch {
      setMsg("Rest well tonight. Tomorrow's a new start.");
    }
    setLoading(false);
  };

  return (
    <SafeAreaView style={s.safe}>
      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>

        <Text style={s.moon}>🌙</Text>
        <Text style={s.title}>SleepWise</Text>
        <Text style={s.sub}>Your AI sleep reminder</Text>

        {/* Enable toggle */}
        <View style={s.card}>
          <View style={s.row}>
            <Text style={s.cardTitle}>Daily reminder</Text>
            <Switch
              value={settings.enabled}
              onValueChange={() => save({ ...settings, enabled: !settings.enabled })}
              trackColor={{ false: '#374151', true: '#7c3aed' }}
              thumbColor="#fff"
            />
          </View>
          {settings.enabled && (
            <Text style={s.activeTag}>✓ Reminds you at {fmt(settings.hour, settings.minute)}</Text>
          )}
        </View>

        {/* Bedtime */}
        <View style={s.card}>
          <Text style={s.cardTitle}>Bedtime</Text>
          <TimePicker
            hour={settings.hour} minute={settings.minute} label="go to sleep"
            onChange={(h, m) => save({ ...settings, hour: h, minute: m })}
          />
        </View>

        {/* Wake time */}
        <View style={s.card}>
          <Text style={s.cardTitle}>Wake time</Text>
          <TimePicker
            hour={settings.wakeHour} minute={settings.wakeMinute} label="wake up"
            onChange={(h, m) => save({ ...settings, wakeHour: h, wakeMinute: m })}
          />
          <Text style={s.sleepDur}>Sleep duration: {sleepLabel}</Text>
        </View>

        {/* Claude message */}
        <View style={s.card}>
          <Text style={s.cardTitle}>Tonight's message</Text>
          {msg ? <Text style={s.msgText}>{msg}</Text> : null}
          <TouchableOpacity style={s.aiBtn} onPress={getMsg} disabled={loadingMsg}>
            {loadingMsg
              ? <ActivityIndicator color="#fff" />
              : <Text style={s.aiBtnText}>✨ Generate with Claude</Text>
            }
          </TouchableOpacity>
        </View>

        {saved && <Text style={s.savedTag}>Saved ✓</Text>}

        <Text style={s.footer}>Open source · Powered by Claude AI</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:      { flex: 1, backgroundColor: '#0f0f1a' },
  scroll:    { padding: 24, paddingBottom: 48 },
  moon:      { fontSize: 48, textAlign: 'center', marginTop: 16 },
  title:     { color: '#fff', fontSize: 32, fontWeight: '700', textAlign: 'center', marginTop: 8 },
  sub:       { color: '#6b7280', fontSize: 14, textAlign: 'center', marginBottom: 32 },
  card:      { backgroundColor: '#1a1a2e', borderRadius: 16, padding: 20, marginBottom: 16 },
  cardTitle: { color: '#e5e7eb', fontSize: 16, fontWeight: '600', marginBottom: 16 },
  row:       { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  activeTag: { color: '#7c3aed', fontSize: 12, marginTop: 8 },
  sleepDur:  { color: '#6b7280', fontSize: 13, textAlign: 'center', marginTop: 12 },
  msgText:   { color: '#d1d5db', fontSize: 15, lineHeight: 24, marginBottom: 16, fontStyle: 'italic' },
  aiBtn:     { backgroundColor: '#7c3aed', borderRadius: 12, padding: 14, alignItems: 'center' },
  aiBtnText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  savedTag:  { color: '#10b981', textAlign: 'center', fontSize: 13, marginVertical: 8 },
  footer:    { color: '#374151', fontSize: 12, textAlign: 'center', marginTop: 16 },
});
