import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from '@capacitor/core';
import type {
  BroadcastMode,
  DailyScheduleItem,
  FillerTrack,
  RadioState,
} from '@/types/radio';

export type NativePlaybackState =
  | 'idle'
  | 'buffering'
  | 'playing'
  | 'paused'
  | 'stopped'
  | 'error';

export interface NativePlaybackSnapshot {
  state: NativePlaybackState;
  isPlaying: boolean;
  isBuffering: boolean;
  isActive: boolean;
  url: string;
  trackKey: string;
  title: string;
  subtext: string;
  mode: BroadcastMode | string;
  isLive: boolean;
  volume: number;
  positionMs: number;
  errorMessage: string;
}

export interface NativeTrackEndedEvent {
  url: string;
  trackKey: string;
  mode: string;
}

export interface NativePlayOptions {
  url: string;
  title: string;
  subtext: string;
  mode: BroadcastMode;
  trackKey: string;
  seekSeconds: number;
  volume: number;
  isLive: boolean;
  forceReload?: boolean;
}

export interface NativeRadioPlayerPlugin {
  play(options: NativePlayOptions): Promise<NativePlaybackSnapshot>;
  pause(): Promise<NativePlaybackSnapshot>;
  togglePlayPause(): Promise<NativePlaybackSnapshot>;
  stop(): Promise<NativePlaybackSnapshot>;
  setVolume(options: { volume: number }): Promise<void>;
  updateMetadata(options: {
    title: string;
    subtext: string;
    mode: BroadcastMode;
    isLive: boolean;
  }): Promise<void>;
  syncProgramData(options: {
    radioState: RadioState;
    schedule: DailyScheduleItem[];
    fillerTracks: FillerTrack[];
  }): Promise<void>;
  getState(): Promise<NativePlaybackSnapshot>;
  addListener(
    eventName: 'playbackState',
    listenerFunc: (snapshot: NativePlaybackSnapshot) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'trackEnded',
    listenerFunc: (event: NativeTrackEndedEvent) => void
  ): Promise<PluginListenerHandle>;
}

export const NativeRadioPlayer =
  registerPlugin<NativeRadioPlayerPlugin>('NativeRadioPlayer');

export const isNativeRadioAvailable = (): boolean =>
  typeof window !== 'undefined' &&
  Capacitor.isNativePlatform() &&
  Capacitor.getPlatform() === 'android' &&
  Capacitor.isPluginAvailable('NativeRadioPlayer');
