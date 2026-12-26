/*
 * Small chart helpers for the sales analytics screen.
 * No library is used: the bars are HTML, the trend is SVG, so the
 * Content-Security-Policy stays strict and the page prints well.
 */
(function () {
  var UI = window.BiftuUI;

  function number(value) {
    return Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  }

  function tooltip() {
    var box = document.getElementById('chart-tip');
    if (!box) {
      box = document.createElement('div');
      box.id = 'chart-tip';
      box.className = 'chart-tip';
      box.hidden = true;
      document.body.appendChild(box);
    }
    return box;
  }

  function showTip(event, html) {
    var box = tooltip();
    box.innerHTML = html;
    box.hidden = false;
    var x = event.clientX + 14;
    var y = event.clientY + 14;
    var maxX = window.innerWidth - box.offsetWidth - 12;
    var maxY = window.innerHeight - box.offsetHeight - 12;
    box.style.left = Math.max(8, Math.min(x, maxX)) + 'px';
    box.style.top = Math.max(8, Math.min(y, maxY)) + 'px';
  }

  function hideTip() {
    var box = document.getElementById('chart-tip');
    if (box) box.hidden = true;
  }

  /*
   * Horizontal bars. One row per medicine: name, bar, value.
   * options: { items, valueKey, title, unit, onSelect, empty }
   */
  function renderBars(container, options) {
    var opt = options || {};
    var items = opt.items || [];
    if (items.length === 0) {
      container.innerHTML = '<div class="empty">' + (opt.empty || 'No sale in this period.') + '</div>';
      return;
    }
    var max = Math.max.apply(
      null,
      items.map(function (item) {
        return Number(item[opt.valueKey || 'revenue']) || 0;
      })
    );
    if (max <= 0) max = 1;

    container.innerHTML =
      '<div class="chart-bars">' +
      items
        .map(function (item, index) {
          var value = Number(item[opt.valueKey || 'revenue']) || 0;
          var width = Math.max(1.5, (value / max) * 100);
          return (
            '<button class="chart-bar-row" type="button" data-chart-id="' + UI.esc(item.id) + '" data-chart-index="' + index + '">' +
            '<span class="cb-rank">' + (item.rank || index + 1) + '</span>' +
            '<span class="cb-name">' + UI.esc(item.name) + '</span>' +
            '<span class="cb-track"><span class="cb-fill" style="width:' + width.toFixed(1) + '%"></span></span>' +
            '<span class="cb-value">' + number(value) + ' ' + UI.esc(opt.unit || 'ETB') + '</span>' +
            '</button>'
          );
        })
        .join('') +
      '</div>';

    container.querySelectorAll('[data-chart-index]').forEach(function (row) {
      var item = items[Number(row.getAttribute('data-chart-index'))];
      row.addEventListener('mousemove', function (event) {
        showTip(
          event,
          '<strong>' + UI.esc(item.name) + '</strong>' +
            (item.generic_name ? '<div class="tip-sub">' + UI.esc(item.generic_name) + '</div>' : '') +
            '<div>Revenue: <strong>' + UI.money(item.revenue) + ' ETB</strong> (' + item.percent_of_revenue + '%)</div>' +
            '<div>Quantity sold: ' + item.quantity + '</div>' +
            '<div>Sales: ' + item.transactions + '</div>' +
            (item.growth_percent !== undefined && item.previous_revenue > 0
              ? '<div>Growth: ' + (item.growth_percent > 0 ? '+' : '') + item.growth_percent + '%</div>'
              : '')
        );
      });
      row.addEventListener('mouseleave', hideTip);
      row.addEventListener('click', function () {
        hideTip();
        if (opt.onSelect) opt.onSelect(item);
      });
    });
  }

  /*
   * Line chart for a trend. options: { points: [{label, revenue, vat, transactions}], unit }
   */
  function renderLine(container, options) {
    var opt = options || {};
    var points = opt.points || [];
    if (points.length === 0) {
      container.innerHTML = '<div class="empty">No sale in this period.</div>';
      return;
    }

    var width = Math.max(560, points.length * 46);
    var height = 230;
    var pad = { top: 16, right: 16, bottom: 46, left: 64 };
    var innerW = width - pad.left - pad.right;
    var innerH = height - pad.top - pad.bottom;
    var max = Math.max.apply(
      null,
      points.map(function (p) {
        return Number(p.revenue) || 0;
      })
    );
    if (max <= 0) max = 1;

    function x(i) {
      return pad.left + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
    }
    function y(value) {
      return pad.top + innerH - (Number(value) / max) * innerH;
    }

    var line = points
      .map(function (p, i) {
        return (i === 0 ? 'M' : 'L') + x(i).toFixed(1) + ' ' + y(p.revenue).toFixed(1);
      })
      .join(' ');
    var area =
      'M' + x(0).toFixed(1) + ' ' + (pad.top + innerH) + ' ' +
      points.map(function (p, i) { return 'L' + x(i).toFixed(1) + ' ' + y(p.revenue).toFixed(1); }).join(' ') +
      ' L' + x(points.length - 1).toFixed(1) + ' ' + (pad.top + innerH) + ' Z';

    var grid = '';
    for (var g = 0; g <= 4; g += 1) {
      var gy = pad.top + (innerH / 4) * g;
      var value = (max / 4) * (4 - g);
      grid +=
        '<line x1="' + pad.left + '" y1="' + gy + '" x2="' + (width - pad.right) + '" y2="' + gy + '" class="chart-grid-line"/>' +
        '<text x="' + (pad.left - 8) + '" y="' + (gy + 4) + '" class="chart-axis" text-anchor="end">' + number(Math.round(value)) + '</text>';
    }

    var dots = points
      .map(function (p, i) {
        return (
          '<circle class="chart-dot" cx="' + x(i).toFixed(1) + '" cy="' + y(p.revenue).toFixed(1) + '" r="4" ' +
          'data-chart-index="' + i + '"/>'
        );
      })
      .join('');

    var labelStep = Math.ceil(points.length / 8);
    var labels = points
      .map(function (p, i) {
        if (i % labelStep !== 0 && i !== points.length - 1) return '';
        return (
          '<text x="' + x(i).toFixed(1) + '" y="' + (height - 20) + '" class="chart-axis" text-anchor="middle">' +
          UI.esc(String(p.label).slice(0, 12)) +
          '</text>'
        );
      })
      .join('');

    container.innerHTML =
      '<div class="chart-line-wrap"><svg viewBox="0 0 ' + width + ' ' + height + '" ' +
      'width="' + width + '" height="' + height + '" role="img" aria-label="Sales trend">' +
      grid +
      '<path d="' + area + '" class="chart-area"/>' +
      '<path d="' + line + '" class="chart-line"/>' +
      dots +
      labels +
      '</svg></div>';

    container.querySelectorAll('.chart-dot').forEach(function (dot) {
      var point = points[Number(dot.getAttribute('data-chart-index'))];
      dot.addEventListener('mousemove', function (event) {
        showTip(
          event,
          '<strong>' + UI.esc(point.label) + '</strong>' +
            '<div>Revenue: <strong>' + UI.money(point.revenue) + ' ETB</strong></div>' +
            '<div>VAT: ' + UI.money(point.vat) + ' ETB</div>' +
            '<div>Quantity sold: ' + point.quantity + '</div>' +
            '<div>Sales: ' + point.transactions + '</div>'
        );
      });
      dot.addEventListener('mouseleave', hideTip);
    });
  }

  window.BiftuCharts = { renderBars: renderBars, renderLine: renderLine, hideTip: hideTip };
})();
