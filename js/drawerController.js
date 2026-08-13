document.addEventListener('DOMContentLoaded', () => {
  const backdrop = document.getElementById('drawer-backdrop');
  const drawerLeft = document.getElementById('drawer-left');
  const drawerRight = document.getElementById('drawer-right');
  const drawerColumns = document.getElementById('drawer-columns');
  
  const tabLeft = document.getElementById('tab-drawer-left');
  const tabRight = document.getElementById('tab-drawer-right');
  const tabColumns = document.getElementById('tab-drawer-columns');

  let activeDrawer = null;

  function openDrawer(side) {
    // Close the other if open
    if (activeDrawer && activeDrawer !== side) {
      closeDrawer(activeDrawer);
    }
    
    activeDrawer = side;
    backdrop.classList.add('active');
    backdrop.setAttribute('aria-hidden', 'false');

    if (side === 'left') {
      drawerLeft.classList.add('open');
      drawerLeft.setAttribute('aria-hidden', 'false');
      tabLeft.classList.add('hidden');
      tabLeft.setAttribute('aria-expanded', 'true');
      const closeBtn = drawerLeft.querySelector('.btn-close-drawer');
      if (closeBtn) closeBtn.focus();
    } else if (side === 'right') {
      drawerRight.classList.add('open');
      drawerRight.setAttribute('aria-hidden', 'false');
      tabRight.classList.add('hidden');
      tabRight.setAttribute('aria-expanded', 'true');
      const closeBtn = drawerRight.querySelector('.btn-close-drawer');
      if (closeBtn) closeBtn.focus();
    } else if (side === 'columns') {
      if (window.ColumnMappingUI) window.ColumnMappingUI.render();
      if (drawerColumns) {
        drawerColumns.classList.add('open');
        drawerColumns.setAttribute('aria-hidden', 'false');
      }
      if (tabColumns) {
        tabColumns.classList.add('hidden');
        tabColumns.setAttribute('aria-expanded', 'true');
      }
      const closeBtn = drawerColumns ? drawerColumns.querySelector('.btn-close-drawer') : null;
      if (closeBtn) closeBtn.focus();
    }
  }

  function closeDrawer(side) {
    if (!side) return;
    
    activeDrawer = null;
    backdrop.classList.remove('active');
    backdrop.setAttribute('aria-hidden', 'true');

    if (side === 'left') {
      drawerLeft.classList.remove('open');
      drawerLeft.setAttribute('aria-hidden', 'true');
      tabLeft.classList.remove('hidden');
      tabLeft.setAttribute('aria-expanded', 'false');
      tabLeft.focus();
    } else if (side === 'right') {
      drawerRight.classList.remove('open');
      drawerRight.setAttribute('aria-hidden', 'true');
      tabRight.classList.remove('hidden');
      tabRight.setAttribute('aria-expanded', 'false');
      tabRight.focus();
    } else if (side === 'columns') {
      if (drawerColumns) {
        drawerColumns.classList.remove('open');
        drawerColumns.setAttribute('aria-hidden', 'true');
      }
      if (tabColumns) {
        tabColumns.classList.remove('hidden');
        tabColumns.setAttribute('aria-expanded', 'false');
        tabColumns.focus();
      }
    }
  }

  function closeActiveDrawer() {
    if (activeDrawer) {
      closeDrawer(activeDrawer);
    }
  }

  // Tabs logic
  if (tabLeft) {
    tabLeft.addEventListener('click', () => {
      if (activeDrawer === 'left') closeDrawer('left');
      else openDrawer('left');
    });
  }
  
  if (tabRight) {
    tabRight.addEventListener('click', () => {
      if (activeDrawer === 'right') closeDrawer('right');
      else openDrawer('right');
    });
  }

  if (tabColumns) {
    tabColumns.addEventListener('click', () => {
      if (activeDrawer === 'columns') closeDrawer('columns');
      else openDrawer('columns');
    });
  }

  // Close buttons inside drawers
  const closeBtns = document.querySelectorAll('.btn-close-drawer');
  closeBtns.forEach(btn => {
    btn.addEventListener('click', () => closeActiveDrawer());
  });

  // Backdrop click
  if (backdrop) {
    backdrop.addEventListener('click', closeActiveDrawer);
  }

  // Escape key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeDrawer) {
      closeActiveDrawer();
    }
  });

  // Expose to window for external control
  window.DrawerController = {
    open: openDrawer,
    close: closeDrawer,
    closeAll: closeActiveDrawer,
    getActive: () => activeDrawer
  };
});
