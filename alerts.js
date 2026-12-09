/*
 * Outage & Planned Maintenance banners.
 *
 * The alerts themselves live in alerts.json. Do not edit them here.
 * To post or resolve an alert, use alerts-editor.html.
 *
 * Used by:
 *   - index.html               (shows the live banners)
 *   - alerts-editor.html       (preview + validation)
 *   - .github/scripts/check-alerts.js  (blocks a deploy if alerts.json is broken)
 */
(function (root) {
    'use strict';

    // Resolved outages stay on the page this long so people can see they're fixed.
    var RESOLVED_VISIBLE_MS = 3 * 60 * 60 * 1000;
    // How often an open page re-checks alerts.json.
    var REFRESH_MS = 5 * 60 * 1000;

    var DATE_FORMAT = { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };

    /*
     * Dates are written as "YYYY-MM-DDTHH:MM" in local (office) time, e.g. "2026-11-19T14:30".
     * Returns a Date, null for an empty value, or undefined if the text is not a valid date.
     */
    function parseDate(value) {
        if (value === null || value === undefined || value === '') return null;
        if (typeof value !== 'string') return undefined;
        var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
        if (!m) return undefined;
        var d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
        // Reject impossible dates like Feb 30 (JS would silently roll them over).
        if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3] ||
            d.getHours() !== +m[4] || d.getMinutes() !== +m[5]) {
            return undefined;
        }
        return d;
    }

    // Only web and email links: blocks "javascript:" and other schemes that could run code on the page.
    function isSafeUrl(url) {
        return /^(https?:\/\/[^\s]+|mailto:[^\s@]+@[^\s@]+)$/i.test(url);
    }

    var DEFAULT_LINK_TEXT = 'More information';

    function linkEl(item, className) {
        var url = (item.linkUrl || '').trim();
        if (!url || !isSafeUrl(url)) return null;
        var wrap = el('div', className);
        var a = el('a', '', (item.linkText || '').trim() || DEFAULT_LINK_TEXT);
        a.href = url;
        if (!/^mailto:/i.test(url)) {
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
        }
        wrap.appendChild(a);
        return wrap;
    }

    function formatDate(d) {
        return d.toLocaleString(undefined, DATE_FORMAT);
    }

    function label(kind, index, item) {
        var name = (kind === 'outages' ? 'Outage' : 'Maintenance') + ' #' + (index + 1);
        if (item && typeof item.title === 'string' && item.title.trim()) {
            name += ' ("' + item.title.trim() + '")';
        }
        return name;
    }

    /* Returns a list of plain-English problems with one entry. Empty list = OK. */
    function validateItem(item, kind, index) {
        var who = label(kind, index, item);
        var errors = [];
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            return [who + ' is not a valid entry.'];
        }
        if (typeof item.title !== 'string' || !item.title.trim()) {
            errors.push(who + ' needs a headline.');
        }
        ['description', 'details', 'linkText', 'linkUrl'].forEach(function (field) {
            if (item[field] !== undefined && item[field] !== null && typeof item[field] !== 'string') {
                errors.push(who + ': "' + field + '" must be text.');
            }
        });
        var linkUrl = typeof item.linkUrl === 'string' ? item.linkUrl.trim() : '';
        var linkText = typeof item.linkText === 'string' ? item.linkText.trim() : '';
        if (linkText && !linkUrl) {
            errors.push(who + ' has link text but no link address.');
        }
        if (linkUrl && !isSafeUrl(linkUrl)) {
            errors.push(who + ': the link address must start with https://, http://, or mailto: (got "' + linkUrl + '").');
        }
        var start = parseDate(item.start);
        var end = parseDate(item.end);
        if (start === null) errors.push(who + ' needs a start time.');
        if (start === undefined) errors.push(who + ': start time "' + item.start + '" is not a valid date/time (use YYYY-MM-DDTHH:MM).');
        if (end === undefined) errors.push(who + ': end time "' + item.end + '" is not a valid date/time (use YYYY-MM-DDTHH:MM).');
        if (kind === 'maintenance' && end === null) errors.push(who + ' needs an end time.');
        if (start && end && end <= start) errors.push(who + ': the end time is not after the start time.');
        return errors;
    }

    /* Validates the whole alerts.json object. Returns a list of problems (empty = OK). */
    function validate(data) {
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            return ['alerts.json must contain an object with "outages" and "maintenance" lists.'];
        }
        var errors = [];
        ['outages', 'maintenance'].forEach(function (kind) {
            if (!Array.isArray(data[kind])) {
                errors.push('alerts.json is missing the "' + kind + '" list.');
                return;
            }
            data[kind].forEach(function (item, i) {
                errors = errors.concat(validateItem(item, kind, i));
            });
        });
        return errors;
    }

    /*
     * Where an entry stands right now:
     *   outages:     'upcoming' | 'active' | 'resolved' (still shown) | 'past' (hidden)
     *   maintenance: 'upcoming' | 'active' | 'past'
     */
    function statusOf(item, kind, now) {
        var start = parseDate(item.start);
        var end = parseDate(item.end);
        if (now < start) return 'upcoming';
        if (!end || now < end) return 'active';
        if (kind === 'outages' && now - end < RESOLVED_VISIBLE_MS) return 'resolved';
        return 'past';
    }

    function isShown(item, kind, now) {
        var s = statusOf(item, kind, now);
        if (kind === 'outages') return s === 'active' || s === 'resolved';
        return s === 'active' || s === 'upcoming';
    }

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function headlineText(item) {
        var title = (item.title || '').trim();
        var desc = (item.description || '').trim();
        return desc ? title + ' - ' + desc : title;
    }

    function validItems(data, kind) {
        var list = data && Array.isArray(data[kind]) ? data[kind] : [];
        return list.filter(function (item, i) {
            var errors = validateItem(item, kind, i);
            if (errors.length && root.console) console.warn('Skipping alert: ' + errors.join(' '));
            return errors.length === 0;
        });
    }

    function renderOutages(section, data, now) {
        var list = section.querySelector('.outage-item');
        var heading = section.querySelector('h2');
        list.innerHTML = '';

        var items = validItems(data, 'outages').filter(function (item) {
            return isShown(item, 'outages', now);
        }).sort(function (a, b) {
            var aActive = statusOf(a, 'outages', now) === 'active';
            var bActive = statusOf(b, 'outages', now) === 'active';
            if (aActive !== bActive) return aActive ? -1 : 1;
            return parseDate(b.start) - parseDate(a.start);
        });

        if (!items.length) {
            section.hidden = true;
            return 0;
        }

        var anyActive = items.some(function (item) { return statusOf(item, 'outages', now) === 'active'; });
        heading.textContent = anyActive ? 'Service Outage' : 'Recent Outage';

        items.forEach(function (item, i) {
            var resolved = statusOf(item, 'outages', now) === 'resolved';
            var start = parseDate(item.start);
            var end = parseDate(item.end);
            if (i > 0) list.appendChild(el('hr'));
            list.appendChild(el('div', 'outage-status ' + (resolved ? 'resolved' : 'active'), resolved ? 'Resolved' : 'Active'));
            var when = 'Started: ' + formatDate(start);
            if (resolved) when += ' - Resolved: ' + formatDate(end);
            list.appendChild(el('div', 'outage-date', when));
            list.appendChild(el('div', 'outage-description', headlineText(item)));
            if (item.details && item.details.trim()) {
                list.appendChild(el('div', 'outage-details', item.details.trim()));
            }
            var link = linkEl(item, 'alert-link');
            if (link) list.appendChild(link);
        });
        section.hidden = false;
        return items.length;
    }

    function renderMaintenance(section, data, now) {
        var list = section.querySelector('.maintenance-container');
        list.innerHTML = '';

        var items = validItems(data, 'maintenance').filter(function (item) {
            return isShown(item, 'maintenance', now);
        }).sort(function (a, b) {
            var aActive = statusOf(a, 'maintenance', now) === 'active';
            var bActive = statusOf(b, 'maintenance', now) === 'active';
            if (aActive !== bActive) return aActive ? -1 : 1;
            return parseDate(a.start) - parseDate(b.start);
        });

        if (!items.length) {
            section.hidden = true;
            return 0;
        }

        items.forEach(function (item) {
            var active = statusOf(item, 'maintenance', now) === 'active';
            var box = el('div', 'maintenance-item ' + (active ? 'active' : 'upcoming'));
            box.appendChild(el('span', 'maintenance-status', active ? 'In Progress' : 'Scheduled'));
            box.appendChild(el('div', 'maintenance-date',
                'Start: ' + formatDate(parseDate(item.start)) + ' - End: ' + formatDate(parseDate(item.end))));
            box.appendChild(el('div', 'maintenance-description', headlineText(item)));
            if (item.details && item.details.trim()) {
                box.appendChild(el('div', 'maintenance-details', item.details.trim()));
            }
            var link = linkEl(item, 'alert-link');
            if (link) box.appendChild(link);
            list.appendChild(box);
        });
        section.hidden = false;
        return items.length;
    }

    /* Draws both banners inside `container` (an element holding .outage-alert and .maintenance-alert). */
    function render(container, data, now) {
        now = now || new Date();
        var outage = container.querySelector('.outage-alert');
        var maint = container.querySelector('.maintenance-alert');
        return {
            outages: outage ? renderOutages(outage, data, now) : 0,
            maintenance: maint ? renderMaintenance(maint, data, now) : 0
        };
    }

    function load(url) {
        // Cache-buster so a just-published change shows up without a hard refresh.
        var sep = url.indexOf('?') === -1 ? '?' : '&';
        return fetch(url + sep + 't=' + Date.now(), { cache: 'no-store' }).then(function (res) {
            if (!res.ok) throw new Error('Could not load ' + url + ' (HTTP ' + res.status + ')');
            return res.json();
        });
    }

    /*
     * Live page entry point: load alerts.json, draw the banners, and re-check every few minutes.
     * If alerts.json can't be loaded, the banners simply stay hidden; the rest of the page is unaffected.
     */
    function start(options) {
        options = options || {};
        var container = options.container || document.querySelector('.alerts-container');
        var url = options.url || 'alerts.json';
        var lastData = null;
        if (!container) return;

        function draw() {
            render(container, lastData || {}, new Date());
            if (options.onRender) options.onRender();
        }

        function refresh() {
            load(url).then(function (data) {
                lastData = data;
            }).catch(function (err) {
                if (root.console) console.warn('Alerts not updated: ' + err.message);
            }).then(draw);
        }

        refresh();
        setInterval(refresh, REFRESH_MS);
    }

    var api = {
        parseDate: parseDate,
        isSafeUrl: isSafeUrl,
        DEFAULT_LINK_TEXT: DEFAULT_LINK_TEXT,
        formatDate: formatDate,
        validate: validate,
        validateItem: validateItem,
        statusOf: statusOf,
        isShown: isShown,
        render: render,
        load: load,
        start: start,
        RESOLVED_VISIBLE_MS: RESOLVED_VISIBLE_MS
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    } else {
        root.HelioAlerts = api;
    }
})(typeof window !== 'undefined' ? window : this);
