/*
 * AppW-grid custom element — first integration prototype.
 * Dojo/GridX are loaded by this component; the host page need not load them.
 * Light DOM is intentional: Dojo popups/dialogs and legacy widgets expect
 * document-level DOM. Theme CSS is global; AppW-specific rules are scoped.
 */
(function () {
  'use strict';

  if (customElements.get('AppW-grid')) return;

  const DEFAULTS = {
    dojoUrl: 'https://oria.github.io/gridx/build/dojo/dojo.js',
    buildRoot: 'https://oria.github.io/gridx/build',
    assetBase: new URL('../', document.currentScript && document.currentScript.src || location.href).href.replace(/\/$/, '')
  };

  let runtimePromise;
  let cssPromise;

  function attr(el, name, fallback) {
    return el.getAttribute(name) || fallback;
  }

  function addStylesheet(url) {
    if ([...document.styleSheets].some(s => s.href === url)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = url;
      link.onload = resolve;
      link.onerror = () => reject(new Error('Could not load stylesheet: ' + url));
      document.head.appendChild(link);
    });
  }

  function loadCss(buildRoot, assetBase) {
    if (cssPromise) return cssPromise;
    cssPromise = Promise.all([
      addStylesheet('AppW-tokens.css'),
      addStylesheet(buildRoot + '/dojo/resources/dojo.css'),
      addStylesheet(buildRoot + '/dijit/themes/claro/claro.css'),
      addStylesheet(buildRoot + '/dijit/themes/claro/document.css'),
      addStylesheet(buildRoot + '/gridx/resources/claro/Gridx.css'),
      addStylesheet('AppW-grid.css'),
      addStylesheet('AppWGridx.css'),
      addStylesheet('AppW-components.css'),
    ]);
    return cssPromise;
  }

  function loadDojo(dojoUrl, buildRoot, assetBase) {
    if (runtimePromise) return runtimePromise;

    if (window.require || window.dojo || window.dijit || window.dojoConfig) {
      return Promise.reject(new Error(
        'A Dojo/AMD loader already exists on this page. This prototype expects to own the Dojo runtime; do not load another Dojo build alongside it.'
      ));
    }

    window.dojoConfig = {
      async: true,
      parseOnLoad: false,
      packages: [
        { name: 'dojo', location: buildRoot + '/dojo' },
        { name: 'dijit', location: buildRoot + '/dijit' },
        { name: 'dojox', location: buildRoot + '/dojox' },
        { name: 'gridx', location: buildRoot + '/gridx' },
        { name: 'AppW', location: 'https://trivedienterprisesinc.github.io/ui/data' }
      ]
    };

    runtimePromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = dojoUrl;
      script.async = true;
      script.onload = () => {
        if (!window.require) return reject(new Error('Dojo loaded but its AMD require() function is missing.'));
        resolve(window.require);
      };
      script.onerror = () => reject(new Error('Could not load Dojo from ' + dojoUrl));
      document.head.appendChild(script);
    });
    return runtimePromise;
  }

  class AppWGrid extends HTMLElement {
    constructor() {
      super();
      this._grid = null;
      this._observer = null;
      this._destroyed = false;
      this._status = null;
      this._mount = null;
      this._resizeQueued = false;
    }

    connectedCallback() {
      if (this._started && !this._destroyed) return;
      this._started = true;
      this._destroyed = false;
      this.classList.add('AppW-grid-host');
      document.body.classList.add('claro');
      this.innerHTML = '<div class="AppW-grid-root"><div class="AppW-grid-theme claro"><div class="AppW-grid-mount" role="region" aria-label="Data grid"></div></div><div class="AppW-grid-status" aria-live="polite">Loading grid…</div></div>';
      this._mount = this.querySelector('.AppW-grid-mount');
      this._status = this.querySelector('.AppW-grid-status');
      this._observeSize();
      this._boot().catch(err => this._showError(err));
    }

    disconnectedCallback() {
      this._destroyed = true;
      if (this._observer) this._observer.disconnect();
      if (this._grid && !this._grid._destroyed) {
        try { this._grid.destroyRecursive ? this._grid.destroyRecursive() : this._grid.destroy(); }
        catch (e) { console.warn('AppW-grid cleanup:', e); }
      }
      this._grid = null;
    }

    async _boot() {
      const dojoUrl = attr(this, 'dojo-url', DEFAULTS.dojoUrl);
      const buildRoot = attr(this, 'build-root', DEFAULTS.buildRoot).replace(/\/$/, '');
      const assetBase = attr(this, 'asset-base', DEFAULTS.assetBase).replace(/\/$/, '');
      await loadCss(buildRoot, assetBase);
      const require = await loadDojo(dojoUrl, buildRoot, assetBase);
      if (this._destroyed) return;

      require([
        'dojo/_base/Deferred',
        'dijit/Toolbar',
        'dijit/form/Button',
        'dijit/form/Select',
        'dijit/Tooltip',
        "dijit/Menu", "dijit/MenuItem", "dijit/form/ComboButton",
        'dojo/on',
        'dojo/_base/connect',
        'dojo/mouse',
        'dojo/query!css2',
        'gridx/tests/support/stores/ItemFileWriteStore',
        'gridx/allModules',
        'gridx/Grid',
        'AppW/TreeNestedTestData'
      ], (Deferred, Toolbar, Button, Select, Tooltip, Menu, MenuItem, ComboButton, on, connect, mouse, qry, storeFactory, modules, Grid, nestedDataSource) => {
        if (this._destroyed) return;
        try {
          this._api = { Deferred, Toolbar, Button, Select, Tooltip, Menu, MenuItem, ComboButton, on, connect, mouse, storeFactory, modules, Grid, nestedDataSource };
          this._createGrid(this._api);
        } catch (err) {
          this._showError(err);
        }
      }, err => this._showError(err));
    }

    _createGrid(api) {
      const { Deferred, Toolbar, Button, Select, Tooltip, Menu, MenuItem, ComboButton, on, connect, mouse, storeFactory, modules, Grid, nestedDataSource } = api;
      const store = storeFactory({ dataSource: nestedDataSource, maxLevel: 4, maxChildrenCount: 10 });
      store.hasChildren = (id, item) => item && store.getValues(item, 'children').length;
      store.getChildren = item => {
        const d = new Deferred();
        window.setTimeout(() => d.callback(store.getValues(item, 'children')), 250);
        return d;
      };

      const layout = [
        { id: 'number', name: 'number', field: 'number', width: '10%' },
        { id: 'string', name: 'string', field: 'string', width: '45%' },
        { id: 'date', name: 'date', field: 'date', width: '22%' },
        { id: 'time', name: 'time', field: 'time', width: '15%' },
        { id: 'bool', name: 'bool', field: 'bool', width: '8%' },
        { id: 'id', name: 'id', field: 'id', width: 'auto' },
        { id: 'hasPriorVersions', name: 'hasPriorVersions', field: 'hasPriorVersions', width: 'auto' }
      ];

      const AppWModules = [
        modules.Tree, modules.Filter, modules.FilterBar, modules.Pagination,
        modules.PaginationBar, modules.ColumnResizer, modules.ExtendedSelectRow,
        modules.CellWidget, modules.Edit, modules.IndirectSelectColumn,
        modules.SingleSort, modules.VirtualVScroller, modules.Bar, modules.Persist
      ];

      const toolbar = new Toolbar();
      const addButton = (label, iconClass, handler, disabled) => {
        const b = new Button({ 
          label, 
          iconClass, 
          onClick: handler, 
          disabled: !!disabled 
        });
        // Nxt line Added Dec02 2026, see log.txt for details
        // Explicitly identify buttons in the ActionBar
        b.domNode.classList.add('AppW-action-button');
        toolbar.addChild(b);
        return b;
      };

      const selectedRows = () => this._grid && this._grid.select && this._grid.select.row.getSelected();
      const editHandler = () => {
        const selected = selectedRows() || [];
        if (selected.length !== 1) {
          window.alert('Please select one record before clicking Edit, or double-click the record.');
          return;
        }
        store.fetchItemByIdentity({ identity: selected[0], onItem: item => {
          if (item) this.dispatchEvent(new CustomEvent('AppW-edit', { detail: item, bubbles: true }));
        }});
      };
      addButton('Create', 'gridxCreateIcon', () => this.dispatchEvent(new CustomEvent('AppW-create', { bubbles: true })));
      addButton('Edit', 'gridxEditIcon', editHandler);
      const qEdit = addButton('QEdit', 'gridxQEditIcon', editHandler, true);
      addButton('Delete', 'gridxDeleteIcon', () => this.dispatchEvent(new CustomEvent('AppW-delete', { detail: selectedRows(), bubbles: true })));
      addButton('Expand All', 'gridxExpandAllIcon', () => this._grid && this._grid.tree && this._grid.tree.expandAll());
      addButton('Collapse All', 'gridxCollapseAllIcon', () => this._grid && this._grid.tree && this._grid.tree.collapseAll());
     

      const viewSelect = new Select({
        name: 'AppWDvSelect', style: 'width:100%;', intermediateChanges: true,
        options: [
          { label: 'By Project\\Module', value: 'Tennessee' },
          { label: 'By Module\\SubModule', value: 'Virginia', selected: true },
          { label: 'By Priority', value: 'Washington' },
          { label: 'By Very Long Title Indeed to test autoWidth', value: 'Floridaa' },
          { label: 'By Quadrant', value: 'Florida' }
        ],
        onChange: value => this.dispatchEvent(new CustomEvent('AppW-view-change', { detail: value, bubbles: true }))
      });

      this._grid = new Grid({
        cacheClass: 'gridx/core/model/cache/Async',
        store,
        structure: layout,
        columnWidthAutoResize: true,
        autoWidth: false,
        autoHeight: false,
        treeNested: true,
		//self defined size handler
        sizeHandler: function() {
          console.log("in size handler");
          return 123;
        },
        paginationBarMessage: "${2} to ${3} of ${0} items ${1} items selected",
        modules: AppWModules,
        barTop: [[viewSelect], [toolbar]],
        style: 'width:100%;height:100%;'
      });
      this._grid.placeAt(this._mount);
      this._grid.persist.enabled = true;
      toolbar.startup();
      this._grid.startup();
      //Added Dec02 2026, see log.txt for details

      // ---------------------------------------------------------
      // FilterButton state and dynamic tooltip
      // ---------------------------------------------------------
      
      const filterButtonNode =
          this._grid.domNode.querySelector(
              '.gridxFilterBar .dijitButton'
          );
      
      if (filterButtonNode) {
      
          filterButtonNode.classList.add('AppW-filter-button');
      
          const updateFilterButton = () => {
              const statusNode =
                  this._grid.domNode.querySelector(
                      '.gridxFilterBarStatus'
                  );
      
              const statusText = statusNode
                  ? statusNode.textContent.trim()
                  : 'No Filter Applied';
      
              const filtered =
                  statusText !== '' &&
                  !/No Filter Applied/i.test(statusText);
      
              // Save the current tooltip text on the button.
              filterButtonNode.setAttribute(
                  'data-tooltip',
                  statusText || 'No Filter Applied'
              );
      
              // Update persistent selected state.
              filterButtonNode.classList.toggle(
                  'is-filtered',
                  filtered
              );
          };
      
          // Initial state.
          updateFilterButton();
      
          // One Tooltip, with content obtained dynamically.
          this._filterTooltip = new Tooltip({
              connectId: this._grid.domNode,
              selector: '.AppW-filter-button',
              getContent: function(matchedNode) {
                  return matchedNode.getAttribute('data-tooltip')
                      || 'No Filter Applied';
              }
          });
      
          // Watch for changes to the GridX FilterBar status.
          this._filterStatusObserver = new MutationObserver(
              updateFilterButton
          );
      
          this._filterStatusObserver.observe(
              this._grid.domNode,
              {
                  childList: true,
                  characterData: true,
                  subtree: true
              }
          );

/*
        //Added MPT Dec04 2026 to move FilterBtn 2 ActionBtn ToolBar & hide FilterBar
        var fWidget = registry.byId((filterButtonNode).id)
        toolbar.addChild(fWidget);    //fails; we nd to add the wid not the domNode
        this._grid.filterBar.hide();
*/
        /* Move GridX's existing FilterButton into our ActionBar */
        const filterBar = this._grid.filterBar;
        if (filterBar && filterBar.btnFilter) {
            const filterButton = filterBar.btnFilter;
        
            // Give it the same visual treatment as the other buttons.
            filterButton.domNode.classList.add(
                'AppW-action-button',
                'AppW-filter-button'
            );
            filterButton.set('iconClass', 'gridxFilterIcon');
            // The original click handler was delegated through
            // FilterBar.onDomClick. Reconnect it after relocation.
            filterButton.set('onClick', function() {
                filterBar.showFilterDialog();
            });
        
            // Reparent the existing widget into the ActionBar.
            toolbar.addChild(filterButton);
        
            // Hide the remaining FilterBar.
            filterBar.hide();
        } else {
            console.warn('GridX FilterBar or FilterButton not available.');
        }

      //Add Tag ComboBtn + associated dropDown
      var tagMenu = new Menu({ style: "display: none;"});
      var AddTagMenuItem = new MenuItem({
          label: "Add",
          iconClass: "gridxTagAddIcon",
          onClick: function(){ alert('tibbie: AddTag'); }
      });
      tagMenu.addChild(AddTagMenuItem);
      var FilterTagMenuItem = new MenuItem({
          label: "FilterBy",
          iconClass: "gridxTagFilterByIcon",
          onClick: function(){ alert('tibbie: FilterByTag'); }
      });
      tagMenu.addChild(FilterTagMenuItem);
      var RemoveTagMenuItem = new MenuItem({
          label: "Remove",
          iconClass: "gridxTagRemoveIcon",
          onClick: function(){ alert('tibbie: RemoveTag'); }
      });
      tagMenu.addChild(RemoveTagMenuItem);
      tagMenu.startup();

      var TagButton = new ComboButton({
          label: "Tags",
          iconClass: "gridxTagIcon",
          dropDown: tagMenu
      });
      toolbar.addChild(TagButton)
      TagButton.startup();

        
      } else {
          console.warn('GridX FilterButton was not found.');
      }


      
      this._grid.domNode.style.width = '100%';
      this._grid.domNode.style.height = '100%';

      connect.connect(this._grid.select.row, 'onSelectionChange', selected => qEdit.set('disabled', selected.length < 2));
      //Default for rowTtips + btns; reset if necc. l8r
      Tooltip.defaultPosition = ['above', 'below'];
      connect.connect(this._grid, 'onRowMouseOver', e => {
        store.fetchItemByIdentity({ identity: e.rowId, onItem: item => {
          if (!item) return;
          const rowNode = this._grid.body.getRowNode({ visualIndex: e.visualIndex });
          Tooltip.show('row Time fld: ' + item.time, rowNode);
          on.once(rowNode, mouse.leave, () => Tooltip.hide(rowNode));
        }});
      });
      connect.connect(this._grid, 'onRowDblClick', e => {
        const item = this._grid.model.byId(e.rowId);
        this.dispatchEvent(new CustomEvent('AppW-edit', { detail: item, bubbles: true }));
      });

      this._status.hidden = true;
      this._scheduleResize();
      this.dispatchEvent(new CustomEvent('AppW-ready', { bubbles: true }));
    }

    // Public lifecycle hooks are primarily for the external test harness.
    destroyGrid() {
      if (!this._grid) return;
      
      //Added Dec02 2026, see log.txt for details
      if (this._filterStatusObserver) {
          this._filterStatusObserver.disconnect();
          this._filterStatusObserver = null;
      }
      if (this._filterTooltip) {
          this._filterTooltip.destroyRecursive();
          this._filterTooltip = null;
      }
      try { this._grid.destroyRecursive ? this._grid.destroyRecursive() : this._grid.destroy(); }
      finally { this._grid = null; this._mount.replaceChildren(); }
    }

    createGrid() {
      if (this._grid || !this._api || this._destroyed) return;
      this._createGrid(this._api);
    }

    _observeSize() {
      if (!('ResizeObserver' in window)) return;
      this._observer = new ResizeObserver(() => this._scheduleResize());
      this._observer.observe(this);
    }

    _scheduleResize() {
      if (this._resizeQueued) return;
      this._resizeQueued = true;
      requestAnimationFrame(() => {
        this._resizeQueued = false;
        if (!this._grid || this._destroyed) return;
        const w = this._mount.clientWidth;
        const h = this._mount.clientHeight;
        if (w <= 0 || h <= 0) return;
        // GridX inherits Dojo widget sizing. resize() recalculates internal
        // viewport geometry after the host's dimensions have changed.
        if (typeof this._grid.resize === 'function') this._grid.resize();
        if (this._grid.body && typeof this._grid.body.refresh === 'function') this._grid.body.refresh();
      });
    }

    _showError(err) {
      console.error('[AppW-grid]', err);
      if (this._status) {
        this._status.hidden = false;
        this._status.textContent = 'Grid could not be loaded: ' + (err && err.message || err);
        this._status.classList.add('is-error');
      }
      this.dispatchEvent(new CustomEvent('AppW-error', { detail: err, bubbles: true }));
    }
  }

  customElements.define('appw-grid', AppWGrid);
})();
