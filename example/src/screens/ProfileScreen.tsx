import { useEffect, useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useAnalytics } from '@zentra-sh/react-native';
import { analytics } from '../analytics';
import { C, Button, Card, Pill, Row } from '../ui';

export default function ProfileScreen() {
  const a = useAnalytics();
  const [, tick] = useState(0);
  const [consentOn, setConsentOn] = useState(true);
  const [loggedIn, setLoggedIn] = useState(false);

  // Reflect identity in the UI. (Real apps just call analytics.* — no polling.)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 600);
    return () => clearInterval(t);
  }, []);

  const login = () => {
    analytics.identify('user_42', { plan: 'pro', email: 'alex@example.com' });
    setLoggedIn(true);
  };

  const upgrade = () =>
    analytics.setUserProperties({ plan: 'enterprise', seats: 5 });

  const logout = () => {
    analytics.reset();
    setLoggedIn(false);
  };

  const toggleConsent = () => {
    if (consentOn) {
      void analytics.optOut();
      setConsentOn(false);
    } else {
      void analytics.optIn();
      setConsentOn(true);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ padding: 16, gap: 16 }}
    >
      <Card>
        <Text style={styles.section}>Identity</Text>
        <Field
          label="SDK ready"
          value={a.isReady() ? 'yes' : 'initialising…'}
        />
        <Field label="Anonymous ID" value={short(a.getAnonymousId())} />
        <Field label="User ID" value={a.getUserId() ?? '— (anonymous)'} />
      </Card>

      <Card>
        <Text style={styles.section}>Account</Text>
        {!loggedIn ? (
          <Button title="Log in (identify user_42)" onPress={login} />
        ) : (
          <>
            <Button
              title="Set property (plan: enterprise)"
              variant="secondary"
              onPress={upgrade}
            />
            <View style={{ height: 10 }} />
            <Button title="Log out (reset)" variant="danger" onPress={logout} />
          </>
        )}
      </Card>

      <Card>
        <Row style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <Text style={styles.section}>Privacy</Text>
          <Pill
            label={consentOn ? 'Collecting' : 'Paused'}
            tone={consentOn ? 'success' : 'danger'}
          />
        </Row>
        <Text style={styles.muted}>
          {consentOn
            ? 'Events are flowing. Turn off to test the consent gate — everything stops sending.'
            : 'Collection is paused. Control events still flow so the dashboard reflects the change.'}
        </Text>
        <View style={{ height: 12 }} />
        <Button
          title={consentOn ? 'Opt out (stop collecting)' : 'Opt in (resume)'}
          variant={consentOn ? 'ghost' : 'success'}
          onPress={toggleConsent}
        />
      </Card>
    </ScrollView>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <Row style={{ justifyContent: 'space-between', marginTop: 8 }}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </Row>
  );
}

function short(id: string | null): string {
  return id ? `${id.slice(0, 8)}…` : '—';
}

const styles = StyleSheet.create({
  section: {
    color: C.muted,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  muted: { color: C.muted, fontSize: 14, lineHeight: 20 },
  value: {
    color: C.text,
    fontSize: 14,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
});
