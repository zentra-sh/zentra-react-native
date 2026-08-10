/**
 * react-native-analytics — public surface.
 *
 * See ../../SDK_CONTRACT.md (at repo root) for the full v1 contract.
 */

export { Analytics, default } from './Analytics';
export { analytics } from './api';
export type { AnalyticsApi } from './api';
export { createAnalytics } from './typed';
export type { TypedAnalytics, EventMap } from './typed';
export { useAnalytics } from './useAnalytics';
export { AnalyticsProvider } from './AnalyticsProvider';
export { useAnalyticsNavigation } from './capture/ScreenAutocapture';
export { useScreenTracking } from './capture/useScreenTracking';
export { AnalyticsTouchHandler } from './capture/TapAutocapture';

// Public types
export type {
  AnalyticsConfig,
  AnalyticsEvent,
  AnalyticsContext,
  AppContext,
  DeviceContext,
  NetworkContext,
  SdkContext,
  InstallContext,
  EventType,
  SessionEventName,
  SessionEventProperties,
  ScreenEventProperties,
  TapEventName,
  TapEventProperties,
  ErrorEventProperties,
  Breadcrumb,
  SystemEventProperties,
  PerformanceEventProperties,
  NetworkEventProperties,
  RemoteConfig,
  ConsentScope,
  ConsentState,
} from './types';
