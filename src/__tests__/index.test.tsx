import * as SDK from '../index';

describe('public surface', () => {
  it('exports the documented entry points', () => {
    expect(typeof SDK.Analytics).toBe('function'); // class
    expect(typeof SDK.default).toBe('function'); // default = Analytics
    expect(typeof SDK.AnalyticsProvider).toBe('function');
    expect(typeof SDK.AnalyticsTouchHandler).toBe('function');
    expect(typeof SDK.useAnalytics).toBe('function');
    expect(typeof SDK.useAnalyticsNavigation).toBe('function');
    expect(typeof SDK.useScreenTracking).toBe('function');
    expect(typeof SDK.createAnalytics).toBe('function');
    expect(SDK.analytics).toBeDefined();
    expect(typeof SDK.analytics.track).toBe('function');
  });
});
