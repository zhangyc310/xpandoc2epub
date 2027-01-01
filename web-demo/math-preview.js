/* Typeset pandoc MathML using the TeX annotation + KaTeX. Falls back to native MathML. */
(function () {
  function texOf(math) {
    var ann = math.querySelector('annotation[encoding="application/x-tex"]');
    return ann ? String(ann.textContent || '').trim() : '';
  }

  function render() {
    var katex = window.katex;
    var maths = document.querySelectorAll('math');
    if (!maths.length) return;
    for (var i = 0; i < maths.length; i++) {
      var math = maths[i];
      if (math.closest('.legacy-math')) continue;
      var tex = texOf(math);
      var display = math.getAttribute('display') === 'block';
      if (!katex || !tex) continue;
      var host = document.createElement(display ? 'div' : 'span');
      host.className = display ? 'katex-display-host' : 'katex-inline-host';
      try {
        katex.render(tex, host, {
          displayMode: display,
          throwOnError: false,
          strict: 'ignore',
        });
        math.replaceWith(host);
      } catch (err) {
        /* keep MathML */
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', render);
  } else {
    render();
  }
})();
