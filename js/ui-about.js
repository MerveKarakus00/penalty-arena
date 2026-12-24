/*!
 * Penalty Arena - the About tab: rules, the payoff table of the chosen pitch, the
 * game-theory story, credits.
 *
 * MIT License - see LICENSE.
 */
(function (root) {
  'use strict';
  const PA = root.PA, D = PA.dom, el = D.el;
  PA.ui = PA.ui || {};

  PA.ui.about = function (app) {
    const t = app.t;
    const host = D.$('#view-about');
    const REPO = 'https://github.com/mervekarakus00/penalty-arena';

    // one-hue ramp for magnitude (dark = rare, bright = likely), white or dark text by luminance
    function ramp(p) {
      const k = Math.max(0, Math.min(1, p));
      const l = 18 + 44 * Math.pow(k, 0.85);
      return { bg: 'hsl(152 52% ' + l.toFixed(1) + '%)', fg: l > 40 ? '#07130d' : '#ffffff' };
    }

    function payoffTable(rules) {
      const head = el('tr', null, el('th', { scope: 'col', class: 'corner' }, el('span', { class: 'sr-only', text: t('pt.corner') })),
        [0, 1, 2, 3, 4, 5].map((d) => el('th', { scope: 'col', text: t('zone.' + d) })),
        el('th', { scope: 'col', class: 'miss-col', text: t('pt.miss') }));
      const body = [0, 1, 2, 3, 4, 5].map((k) => el('tr', null,
        el('th', { scope: 'row', text: t('zone.' + k) }),
        [0, 1, 2, 3, 4, 5].map((d) => {
          const p = rules.goal[k][d], c = ramp(p);
          return el('td', { class: 'pt-cell', style: { background: c.bg, color: c.fg }, title: t('pt.cell', { k: t('zone.' + k), d: t('zone.' + d), p: Math.round(p * 100) }), text: String(Math.round(p * 100)) });
        }),
        el('td', { class: 'pt-miss', text: Math.round(rules.miss[k] * 100) + '%' })));
      return el('div', { class: 'table-wrap' }, el('table', { class: 'payoff' }, el('caption', { text: t('pt.caption') }), el('thead', null, head), el('tbody', null, body)));
    }

    function bars(title, mix) {
      return el('div', { class: 'mixbars' }, el('h5', { text: title }),
        mix.map((p, z) => el('div', { class: 'mixrow' },
          el('span', { class: 'mixlabel', text: t('zone.' + z) }),
          el('span', { class: 'mixtrack' }, el('span', { class: 'mixfill', style: { width: (p * 100).toFixed(1) + '%' } })),
          el('span', { class: 'mixval', text: (p * 100).toFixed(0) + '%' }))));
    }

    function render() {
      D.clear(host);
      const def = PA.rulesets.def(app.rulesetId), rules = PA.rulesets.get(def.id), eq = PA.equilibrium(rules);
      const p = (key, params) => el('p', null, D.rich(t(key, params)));
      host.append(
        el('div', { class: 'panel intro' }, el('h2', { text: t('about.title') }), el('p', { class: 'lede' }, D.rich(t('about.lede')))),
        el('div', { class: 'panel prose' },
          el('h3', { text: t('about.rules') }),
          el('ul', null, ['r1', 'r2', 'r3', 'r4'].map((k) => el('li', null, D.rich(t('about.rules.' + k))))),
          el('h3', { text: t('about.theory') }),
          p('about.theory.p1'), p('about.theory.p2'),
          el('div', { class: 'opt' }, el('h4', { text: t('pitch.label') }),
            el('div', { class: 'seg', role: 'radiogroup', 'aria-label': t('pitch.label') },
              PA.rulesets.list.map((r) => el('label', { class: 'seg-item' + (r.id === def.id ? ' on' : '') },
                el('input', { type: 'radio', name: 'about-pitch', class: 'sr-only', checked: r.id === def.id, on: { change: () => app.setRuleset(r.id) } }),
                el('span', { text: app.pick(r.name) })))),
            el('p', { class: 'hint', text: app.pick(def.blurb) })),
          payoffTable(rules),
          el('p', { class: 'hint', text: t('pt.legend') }),
          el('div', { class: 'eq' },
            el('p', null, D.rich(t('about.eq', { v: D.fmt.pct(eq.value, 1) }))),
            el('div', { class: 'mix-grid' }, bars(t('about.eq.kick'), eq.kick), bars(t('about.eq.dive'), eq.dive))),
          p('about.theory.p3'),
          el('h3', { text: t('about.bots') }),
          p('about.bots.p1'), p('about.bots.p2'),
          el('h3', { text: t('about.safe') }),
          p('about.safe.p1'),
          el('h3', { text: t('about.credits') }),
          p('about.credits.p1'), p('about.credits.p2'),
          el('p', { class: 'cta' },
            el('a', { class: 'btn primary', href: REPO, target: '_blank', rel: 'noopener noreferrer', text: t('about.repo') }),
            ' ',
            el('a', { class: 'btn', href: REPO + '/blob/main/CONTRIBUTING.md', target: '_blank', rel: 'noopener noreferrer', text: t('about.contribute') }))));
    }

    app.onLang(render);
    app.onRuleset(render);
    render();
    return { onShow() {}, onHide() {} };
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
