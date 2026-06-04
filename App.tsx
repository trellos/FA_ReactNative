import React, { useState } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  StatusBar,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import ConstellationGame from './src/ConstellationGame';
import {
  CONSTELLATIONS,
  CONSTELLATION_KEYS,
  getConstellation,
  randomConstellationKey,
} from './src/constellations';

// ============================================================
// Debug picker is dev-only by construction; release builds launch a
// random constellation (matches Unity). __DEV__ is false in release
// bundles, so there is no manual flag to remember to flip before shipping.
const DEBUG_MENU = __DEV__;
// ============================================================

export default function App() {
  const [selected, setSelected] = useState<string | null>(
    DEBUG_MENU ? null : randomConstellationKey(),
  );

  if (DEBUG_MENU && selected === null) {
    return (
      <SafeAreaProvider>
        <StatusBar hidden />
        <SafeAreaView style={styles.menu}>
          <Text style={styles.title}>Constellations · debug</Text>
          <Text style={styles.subtitle}>
            {CONSTELLATION_KEYS.length} constellations — tap to launch
          </Text>
          <ScrollView contentContainerStyle={styles.grid}>
            <Pressable
              style={[styles.chip, styles.random]}
              onPress={() => setSelected(randomConstellationKey())}
            >
              <Text style={styles.chipText}>🎲 Random</Text>
            </Pressable>
            {CONSTELLATION_KEYS.map(k => (
              <Pressable
                key={k}
                style={styles.chip}
                onPress={() => setSelected(k)}
              >
                <Text style={styles.chipText}>{CONSTELLATIONS[k].name}</Text>
                <Text style={styles.chipSub}>
                  {CONSTELLATIONS[k].stars.length}★
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  const key = selected!;
  return (
    <SafeAreaProvider>
      <StatusBar hidden />
      <View style={{ flex: 1, backgroundColor: '#190f48' }}>
        <ConstellationGame
          key={key}
          cKey={key}
          data={getConstellation(key)}
          onExit={
            DEBUG_MENU
              ? () => setSelected(null)
              : () => setSelected(randomConstellationKey())
          }
        />
        {DEBUG_MENU && (
          <Pressable style={styles.back} onPress={() => setSelected(null)}>
            <Text style={styles.backText}>‹ Menu</Text>
          </Pressable>
        )}
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  menu: {
    flex: 1,
    backgroundColor: '#140c3a',
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  title: { color: 'white', fontSize: 22, fontWeight: '700' },
  subtitle: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 13,
    marginTop: 2,
    marginBottom: 14,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingBottom: 30 },
  chip: {
    backgroundColor: '#2a1f7a',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    minWidth: 104,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  random: { backgroundColor: '#c01f8f' },
  chipText: { color: 'white', fontSize: 15, fontWeight: '600' },
  chipSub: { color: 'rgba(255,255,255,0.55)', fontSize: 12 },
  back: {
    position: 'absolute',
    top: 14,
    left: 14,
    backgroundColor: 'rgba(0,0,0,0.35)',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
  },
  backText: { color: 'white', fontSize: 15, fontWeight: '600' },
});
