/*
 * DSH browser entry, authored directly in the host's module-loader format so
 * the plugin keeps its no-build installation. React is a platform module.
 */
window.__ModuleLoader__.load({
  id: 'dsh-field-atlas',
  factory: (require) => {
    const module = { exports: {} }
    const React = require('react')
    const TAB_ID = 'dsh-field-atlas/workbench'
    const PANEL_ID = 'field-atlas'

    function AtlasIcon({ size = 16 }) {
      return React.createElement('svg', {
        width: size, height: size, viewBox: '0 0 20 20', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.5, 'aria-hidden': 'true',
      },
        React.createElement('circle', { cx: 4, cy: 10, r: 2 }),
        React.createElement('circle', { cx: 15, cy: 4, r: 2 }),
        React.createElement('circle', { cx: 15, cy: 16, r: 2 }),
        React.createElement('path', { d: 'M6 9 13 5M6 11l7 4' }),
      )
    }

    function WorkbenchFrame({ root } = {}) {
      const src = React.useMemo(() => {
        // Science Space maps webServer routes at the origin root. An absolute
        // root path also works in DSH and survives reverse-proxy prefixes.
        const url = new URL('/field-atlas/', document.baseURI)
        if (typeof root === 'string' && root) url.searchParams.set('root', root)
        return url.href
      }, [root])
      return React.createElement('iframe', {
        src,
        title: 'Field Atlas 科研工作台',
        style: {
          display: 'block', flex: '1 1 auto', minHeight: 0, width: '100%', height: '100%',
          border: 0, background: 'var(--dsw-alias-bg-base, #f5f7fb)',
        },
        allow: 'clipboard-write',
      })
    }

    function WorkbenchTab(props) {
      const info = props.useTabInfo()
      const params = info.tab.navigation.params || {}
      return React.createElement(WorkbenchFrame, {
        root: params.root,
        key: `${params.root || ''}:${info.tab.navigation.revision}`,
      })
    }

    function MainWorkbench() {
      return React.createElement(WorkbenchFrame)
    }

    function apply(ctx) {
      console.log('[field-atlas] client loaded: main workbench + right-sidebar tab')
      // Global main panel: one click in the left sidebar opens the workbench,
      // even before a Session exists. Slot injection handles late shell setup.
      ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
      }, MainWorkbench)), 'field-atlas: main workbench')
      ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 20,
        label: () => 'Field Atlas 科研工作台',
      }, AtlasIcon)), 'field-atlas: sidebar entry')

      // Keep the per-Session right-sidebar surface as an alternative view.
      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: TAB_ID,
        kind: 'field-atlas',
        keepMounted: true,
        title: () => 'Field Atlas',
        guide: [{
          id: 'workbench',
          order: 30,
          title: () => 'Field Atlas',
          description: () => '交互式领域知识树、细分方向、open problems 与跨领域交叉',
          icon: AtlasIcon,
        }],
      }), 'field-atlas: tab type')
      ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab',
        key: TAB_ID,
      }, WorkbenchTab)), 'field-atlas: tab body')
    }

    module.exports = { apply, inject: ['slots', 'sidebarRightTabs'] }
    return module.exports
  },
})
