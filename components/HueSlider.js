import React, { useRef } from 'react';
import { View, PanResponder, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

// Franja arcoíris (0-360°) con una perilla arrastrable — es el "selector libre" de color,
// sin agregar ninguna librería nueva (usa PanResponder, que ya viene con React Native, y
// LinearGradient, que ya está instalado en el proyecto).
const HUE_STOPS = [
  '#ff0000',
  '#ffff00',
  '#00ff00',
  '#00ffff',
  '#0000ff',
  '#ff00ff',
  '#ff0000',
];

export default function HueSlider({ hue, onChange, width = 260 }) {
  const updateFromX = (x) => {
    const clamped = Math.max(0, Math.min(width, x));
    onChange(Math.round((clamped / width) * 359));
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (evt) => updateFromX(evt.nativeEvent.locationX),
      onPanResponderMove: (evt) => updateFromX(evt.nativeEvent.locationX),
    })
  ).current;

  return (
    <View {...panResponder.panHandlers} style={[styles.track, { width }]}>
      <LinearGradient
        colors={HUE_STOPS}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
      <View pointerEvents="none" style={[styles.thumb, { left: (hue / 359) * (width - 24) }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 28, borderRadius: 14, overflow: 'hidden', justifyContent: 'center' },
  thumb: {
    position: 'absolute',
    top: 2,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#fff',
    borderWidth: 2,
    borderColor: '#0f172a',
  },
});
