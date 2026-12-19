import { describe, expect, it } from 'vitest';
import { GUEST_CSS, GUEST_HTML, GUEST_JS } from '../../../src/main/services/localRequestPage';

describe('localRequestPage', () => {
  it('preserves all untouchable Lantify integration markers', () => {
    expect(GUEST_HTML).toContain('<!--nav-extra-->');
    expect(GUEST_HTML).toContain('<span class="pnav-by">by Lantify</span>');
    expect(GUEST_HTML).toContain('<script src="/app.js"></script>');
  });

  it('never uses innerHTML in guest HTML or JS', () => {
    expect(GUEST_HTML).not.toMatch(/innerHTML/i);
    expect(GUEST_JS).not.toMatch(/innerHTML/i);
  });

  it('enforces mandatory locked seat onboarding without skip or change buttons', () => {
    expect(GUEST_HTML).not.toContain('id="ob-skip"');
    expect(GUEST_HTML).not.toContain('Cambiar');
    expect(GUEST_HTML).toContain('id="seat-bar"');
    expect(GUEST_HTML).toContain('id="quota-pill"');
    expect(GUEST_HTML).toContain('id="rules-modal"');
  });

  it('includes moment banner, quick chips, duplicate warning, cooldown countdown, pendingReason and self-cancel', () => {
    expect(GUEST_HTML).toContain('id="moment"');
    expect(GUEST_HTML).toContain('id="moment-chips"');
    expect(GUEST_HTML).toContain('id="sheet-dup"');
    expect(GUEST_JS).toContain('limit_table');
    expect(GUEST_JS).toContain('limit_hour');
    expect(GUEST_JS).toContain("method: 'DELETE'");
    expect(GUEST_JS).toContain("?client=' + encodeURIComponent(client)");
    expect(GUEST_JS).toContain("máx ' + maxTable + '/h");
    expect(GUEST_JS).toContain("Espera ' + left + ' s");
  });

  it('moves reactions to a floating corner FAB + tray with reduced-motion CSS', () => {
    expect(GUEST_HTML).toContain('id="k-react-fab"');
    expect(GUEST_HTML).toContain('id="k-react-tray"');
    expect(GUEST_HTML).not.toContain('id="k-react"');
    expect(GUEST_CSS).toContain('.react-fab');
    expect(GUEST_CSS).toContain('.react-tray');
    expect(GUEST_CSS).toContain('prefers-reduced-motion:no-preference');
  });
});
