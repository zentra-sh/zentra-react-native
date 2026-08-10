/**
 * <AnalyticsTouchHandler> — wraps the app root and captures taps + long
 * presses anywhere in the tree.
 *
 * Usage:
 *   <AnalyticsProvider apiKey="...">
 *     <AnalyticsTouchHandler currentScreenName={currentScreen}>
 *       <App />
 *     </AnalyticsTouchHandler>
 *   </AnalyticsProvider>
 *
 * This v1 implementation uses a top-level <View onTouchEnd> at the root.
 * It captures the gesture coordinates (normalised + absolute) but cannot
 * walk the React tree to identify *which* component was tapped — that
 * needs a native hook on UIWindow.sendEvent / Window.dispatchTouchEvent.
 * For v1 we report `element_id: 'unknown'` and let the dashboard derive
 * heatmaps from coordinates + screen name; future work adds React-side
 * element inspection.
 */

import { useRef, type PropsWithChildren } from 'react';
import { View, Dimensions, type GestureResponderEvent } from 'react-native';
import { Analytics } from '../Analytics';

interface Props extends PropsWithChildren {
  /**
   * Optional override for the tap's screen name. Normally you DON'T set this —
   * the SDK tags taps with the screen it last tracked (auto-capture or
   * `screen()`). Pass it only if you're not using screen tracking at all.
   */
  currentScreenName?: string;

  /**
   * When false, mounts as a passthrough. Useful for tests / opt-out.
   * Default: true.
   */
  enabled?: boolean;

  /**
   * Long-press threshold in ms. Default 500.
   */
  longPressThresholdMs?: number;
}

export function AnalyticsTouchHandler({
  currentScreenName,
  enabled = true,
  longPressThresholdMs = 500,
  children,
}: Props) {
  const startedAt = useRef<number>(0);
  const startCoords = useRef<{ x: number; y: number } | null>(null);

  if (!enabled) {
    return <>{children}</>;
  }

  const handleStart = (e: GestureResponderEvent) => {
    startedAt.current = Date.now();
    startCoords.current = {
      x: e.nativeEvent.pageX,
      y: e.nativeEvent.pageY,
    };
  };

  const handleEnd = (e: GestureResponderEvent) => {
    if (!startCoords.current) return;
    const duration = Date.now() - startedAt.current;
    const win = Dimensions.get('window');

    const eventName: 'tap' | 'long_press' =
      duration >= longPressThresholdMs ? 'long_press' : 'tap';

    try {
      Analytics.getInstance()._emitTapEvent(eventName, {
        screen_name: currentScreenName,
        element_id: 'unknown', // v1: no React element inspection yet
        element_text_masked: null,
        coords_absolute: [e.nativeEvent.pageX, e.nativeEvent.pageY],
        coords_normalized: [
          clamp01(e.nativeEvent.pageX / win.width),
          clamp01(e.nativeEvent.pageY / win.height),
        ],
        duration_ms: duration,
        orientation: win.width > win.height ? 'landscape' : 'portrait',
      });
    } catch {
      // SDK not initialised — silent
    }

    startCoords.current = null;
  };

  // Capture is observational only — we don't claim the responder so gestures
  // still flow down to child components. We use `onTouchStart`/`onTouchEnd`
  // (lifecycle events that fire regardless of responder ownership) rather
  // than the responder chain to avoid duplicate events.
  return (
    <View style={{ flex: 1 }} onTouchStart={handleStart} onTouchEnd={handleEnd}>
      {children}
    </View>
  );
}

function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0;
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}
