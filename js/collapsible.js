document.addEventListener('DOMContentLoaded', () => {
  const collapsibles = document.querySelectorAll('[data-collapsible]');
  
  collapsibles.forEach(card => {
    const key = card.getAttribute('data-collapsible');
    const header = card.querySelector('.collapsible-header');
    const content = card.querySelector('.collapsible-content');
    const btn = card.querySelector('.btn-collapse');
    
    if (!header || !content || !btn) return;
    
    // Read state from localStorage (null or empty means expanded by default)
    const savedState = localStorage.getItem('pscalc_collapse_' + key);
    let isCollapsed = savedState === 'true';
    
    // Initialize UI
    updateUI(isCollapsed, false);
    
    function updateUI(collapsed, withTransition = true) {
      if (!withTransition) {
        content.style.transition = 'none';
      } else {
        content.style.transition = ''; // restore CSS transition
      }

      if (collapsed) {
        content.setAttribute('aria-hidden', 'true');
        header.setAttribute('aria-expanded', 'false');
        btn.textContent = '▶';
      } else {
        content.removeAttribute('aria-hidden');
        header.setAttribute('aria-expanded', 'true');
        btn.textContent = '▼';
      }

      if (!withTransition) {
        // force reflow to ensure transition is disabled for this frame
        void content.offsetHeight;
        content.style.transition = '';
      }
    }
    
    function toggleCollapse() {
      const currentlyCollapsed = content.getAttribute('aria-hidden') === 'true';
      const newState = !currentlyCollapsed;
      localStorage.setItem('pscalc_collapse_' + key, String(newState));
      updateUI(newState, true);
    }
    
    // Toggle on click
    header.addEventListener('click', (e) => {
      // Ignore clicks on buttons/links inside header (like btn-add-condition)
      if (e.target.closest('button:not(.btn-collapse)') || e.target.closest('a') || e.target.closest('input')) {
        return;
      }
      toggleCollapse();
    });
    
    // Keyboard support
    header.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleCollapse();
      }
    });
  });
  
  // Expose global API to auto-collapse after calculation
  window.CollapsibleController = {
    collapse: function(key) {
      const card = document.querySelector(`[data-collapsible="${key}"]`);
      if (card) {
        const content = card.querySelector('.collapsible-content');
        const header = card.querySelector('.collapsible-header');
        const btn = card.querySelector('.btn-collapse');
        
        if (content && header && btn) {
          content.setAttribute('aria-hidden', 'true');
          header.setAttribute('aria-expanded', 'false');
          btn.textContent = '▶';
          
          // update state for internal logic if needed
          // Since it's external, we just update DOM and localStorage
          localStorage.setItem('pscalc_collapse_' + key, 'true');
        }
      }
    }
  };
});
