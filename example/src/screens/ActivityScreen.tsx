import { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  NativeModules,
  StyleSheet,
} from 'react-native';
import { analytics } from '../analytics';
import { simStep, simBurst } from '../simulator';
import { C, Button, Card } from '../ui';

const SIM_INTERVAL_MS = 1500;

export default function ActivityScreen() {
  const [last, setLast] = useState<string>(
    'Tap anything — watch the dashboard Live page.'
  );

  // Auto-simulator: fires a realistic journey on a loop so the dashboard fills.
  const [simOn, setSimOn] = useState(false);
  const [simCount, setSimCount] = useState(0);
  const [simLast, setSimLast] = useState('idle');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (simOn) {
      timer.current = setInterval(() => {
        const label = simStep();
        setSimLast(label);
        setSimCount((n) => n + 1);
      }, SIM_INTERVAL_MS);
    } else if (timer.current) {
      clearInterval(timer.current);
      timer.current = null;
    }
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [simOn]);

  const note = (s: string) => setLast(s);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ padding: 16, gap: 16 }}
    >
      <Card>
        <Text style={styles.section}>Auto-simulator</Text>
        <Text style={styles.note}>
          Fires a realistic shopping journey (screens, events, revenue, taps,
          errors) through the SDK every {Math.round(SIM_INTERVAL_MS / 1000)}s —
          watch the dashboard Live page fill.
        </Text>
        <Text
          style={[
            styles.note,
            { color: simOn ? C.success : C.muted, marginTop: 8 },
          ]}
        >
          {simOn ? '● running' : '○ stopped'} · {simCount} events sent · last:{' '}
          {simLast}
        </Text>
        <View style={{ height: 12 }} />
        <Button
          title={simOn ? 'Stop simulation' : 'Start simulation'}
          variant={simOn ? 'danger' : 'success'}
          onPress={() => setSimOn((v) => !v)}
        />
        <View style={{ height: 10 }} />
        <Button
          title="Fire 20 events now"
          variant="secondary"
          onPress={() => {
            simBurst(20);
            setSimCount((n) => n + 20);
            setSimLast('burst of 20');
          }}
        />
      </Card>

      <Card>
        <Text style={styles.h}>Developer playground</Text>
        <Text style={styles.note}>{last}</Text>
      </Card>

      <Card>
        <Text style={styles.section}>Custom events</Text>
        <Button
          title="track('button_pressed')"
          onPress={() => {
            analytics.track('button_pressed', {
              location: 'activity',
              label: 'demo',
            });
            note('Sent button_pressed');
          }}
        />
        <Spacer />
        <Button
          title="Rate the app ★★★★★"
          variant="secondary"
          onPress={() => {
            analytics.track('app_rated', { stars: 5 });
            note('Sent app_rated (5★)');
          }}
        />
      </Card>

      <Card>
        <Text style={styles.section}>Errors & breadcrumbs</Text>
        <Button
          title="addBreadcrumb"
          variant="secondary"
          onPress={() => {
            analytics.addBreadcrumb({
              category: 'custom',
              message: 'Playground breadcrumb',
              level: 'info',
            });
            note('Added a breadcrumb (rides with the next error)');
          }}
        />
        <Spacer />
        <Button
          title="captureException (handled)"
          variant="secondary"
          onPress={() => {
            analytics.captureException(
              new Error('Handled demo error'),
              { where: 'activity' },
              { level: 'warning' }
            );
            note('Reported a handled error');
          }}
        />
        <Spacer />
        <Button
          title="Throw uncaught JS error"
          variant="danger"
          onPress={() => {
            throw new Error('Uncaught demo error from Activity');
          }}
        />
        <Spacer />
        <Button
          title="Force NATIVE crash (relaunch to send)"
          variant="danger"
          onPress={() => {
            note('Crashing… relaunch the app; the crash sends on next launch.');
            NativeModules.AnalyticsNative?.crashForTesting?.();
          }}
        />
      </Card>

      <Card>
        <Text style={styles.section}>Transport</Text>
        <Button
          title="flush() — send the queue now"
          variant="secondary"
          onPress={() => {
            void analytics.flush();
            note('Flushed the queue');
          }}
        />
      </Card>
    </ScrollView>
  );
}

function Spacer() {
  return <Text style={{ height: 10 }} />;
}

const styles = StyleSheet.create({
  h: { color: C.text, fontSize: 18, fontWeight: '800' },
  note: { color: C.muted, fontSize: 13, marginTop: 6, lineHeight: 19 },
  section: {
    color: C.muted,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 12,
  },
});
