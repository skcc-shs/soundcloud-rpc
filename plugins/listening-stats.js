/**
 * @name Listening Stats
 * @author soundcloud-rpc
 * @version 1.0.0
 * @description Keeps a local play history and shows your top tracks, top artists and listening time for today, 7 days, 30 days or all time.
 * @license MIT
 */

// Everything in page() runs inside the SoundCloud page. It is serialised with
// toString(), so it must not reference anything outside its own body.
function page() {
    if (window.__scrpcListeningStatsLoaded) return;
    window.__scrpcListeningStatsLoaded = true;

    // ---- shared player-bar UI helpers (duplicated in each plugin: plugins are single files) ----
    var kit = (function () {
        var DOCK_ID = 'scrpc-dock';
        var BASE_CSS =
            '.panel{box-sizing:border-box;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;' +
            'color:#222;background:#fff;border:1px solid rgba(0,0,0,.14);border-radius:10px;' +
            'box-shadow:0 8px 30px rgba(0,0,0,.28);padding:12px;width:280px;max-height:70vh;overflow:auto}' +
            '.panel.dark{color:#eee;background:#1c1c1c;border-color:rgba(255,255,255,.16)}' +
            '.panel *{box-sizing:border-box;font-family:inherit}' +
            'h3{margin:0 0 8px;font-size:13px;font-weight:700}' +
            'hr{border:0;border-top:1px solid rgba(128,128,128,.3);margin:10px 0}' +
            'button{font:inherit;font-size:12px;color:inherit;background:rgba(128,128,128,.16);' +
            'border:1px solid rgba(128,128,128,.3);border-radius:6px;padding:5px 9px;cursor:pointer}' +
            'button:hover{background:rgba(128,128,128,.3)}' +
            'button.on{background:#f50;border-color:#f50;color:#fff}' +
            '.row{display:flex;align-items:center;gap:8px;margin:6px 0}' +
            '.wrap{flex-wrap:wrap}.grow{flex:1;min-width:0}' +
            '.muted{opacity:.65;font-size:11px}' +
            '.cut{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
            'input[type=range]{flex:1;min-width:0;accent-color:#f50}' +
            'input[type=checkbox]{accent-color:#f50}';

        function esc(value) {
            return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
                return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
            });
        }

        function isDark() {
            var nodes = [document.querySelector('.playControls__inner'), document.body, document.documentElement];
            for (var i = 0; i < nodes.length; i++) {
                if (!nodes[i]) continue;
                var color = getComputedStyle(nodes[i]).backgroundColor || '';
                var m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/.exec(color);
                if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) continue;
                return 0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3] < 128;
            }
            return window.matchMedia('(prefers-color-scheme: dark)').matches;
        }

        // One shared container in the player bar holds every plugin's button.
        function dock() {
            var el = document.getElementById(DOCK_ID);
            if (!el) {
                el = document.createElement('div');
                el.id = DOCK_ID;
            }
            var bar = document.querySelector('.playControls__elements');
            var parent = bar || document.body;
            if (parent && el.parentNode !== parent) parent.appendChild(el);
            el.style.cssText = bar
                ? 'display:flex;align-items:center;gap:6px;margin-left:12px;flex:0 0 auto;'
                : 'display:flex;gap:6px;position:fixed;right:16px;bottom:58px;z-index:2147483000;';
            return el;
        }

        function setActive(button, on) {
            button.style.color = on ? '#f50' : 'inherit';
            button.style.borderColor = on ? '#f50' : 'rgba(128,128,128,.5)';
        }

        function button(label, title, onClick) {
            var b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            b.title = title;
            b.setAttribute('aria-label', title);
            b.style.cssText =
                'all:unset;box-sizing:border-box;cursor:pointer;height:28px;min-width:30px;padding:0 8px;' +
                'border-radius:14px;border:1px solid rgba(128,128,128,.5);text-align:center;white-space:nowrap;' +
                'font:600 11px/26px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:inherit;';
            b.addEventListener('click', function (event) {
                event.preventDefault();
                event.stopPropagation();
                onClick(event);
            });
            dock().appendChild(b);
            return b;
        }

        // SoundCloud can re-render the player bar; put the button back if it drops out.
        function keepMounted(b) {
            return setInterval(function () {
                var d = dock();
                if (b.parentNode !== d) d.appendChild(b);
            }, 2000);
        }

        function removeButton(b) {
            b.remove();
            var d = document.getElementById(DOCK_ID);
            if (d && !d.children.length) d.remove();
        }

        function panel(anchor, css, html) {
            var host = document.createElement('div');
            host.style.cssText = 'all:initial;position:fixed;z-index:2147483600;display:none;';
            var root = host.attachShadow({ mode: 'open' });
            root.innerHTML = '<style>' + BASE_CSS + (css || '') + '</style><div class="panel">' + html + '</div>';
            document.body.appendChild(host);
            var box = root.querySelector('.panel');

            function isOpen() {
                return host.style.display !== 'none';
            }
            function place() {
                var r = anchor.getBoundingClientRect();
                var w = box.offsetWidth;
                var h = box.offsetHeight;
                var left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w));
                var top = Math.max(8, r.top - h - 10);
                host.style.left = left + 'px';
                host.style.top = top + 'px';
            }
            function open() {
                box.classList.toggle('dark', isDark());
                host.style.display = 'block';
                place();
            }
            function close() {
                host.style.display = 'none';
            }
            function onDown(event) {
                if (!isOpen()) return;
                var path = event.composedPath ? event.composedPath() : [];
                if (path.indexOf(host) === -1 && path.indexOf(anchor) === -1) close();
            }
            function onKey(event) {
                if (event.key === 'Escape') close();
            }
            document.addEventListener('pointerdown', onDown, true);
            document.addEventListener('keydown', onKey, true);

            return {
                root: root,
                box: box,
                isOpen: isOpen,
                place: place,
                open: open,
                close: close,
                toggle: function () {
                    if (isOpen()) close();
                    else open();
                },
                destroy: function () {
                    document.removeEventListener('pointerdown', onDown, true);
                    document.removeEventListener('keydown', onKey, true);
                    host.remove();
                },
            };
        }

        return {
            css: BASE_CSS,
            esc: esc,
            isDark: isDark,
            button: button,
            setActive: setActive,
            keepMounted: keepMounted,
            removeButton: removeButton,
            panel: panel,
        };
    })();
    // ---- end shared helpers ----

    var STORAGE_KEY = 'scrpc-listening-stats';
    var MAX_PLAYS = 20000;
    // A track counts as played once it has been heard for this many seconds.
    var MIN_PLAY_SECONDS = 30;
    var SAVE_EVERY_MS = 10000;
    var DAY_MS = 24 * 60 * 60 * 1000;

    var ko = /^ko/i.test(navigator.language || '');
    var T = ko
        ? {
              button: '재생 통계',
              title: '재생 통계',
              today: '오늘',
              week: '7일',
              month: '30일',
              all: '전체',
              plays: '재생',
              time: '청취 시간',
              tracks: '곡',
              artists: '아티스트',
              topTracks: '많이 들은 곡',
              topArtists: '많이 들은 아티스트',
              empty: '아직 기록이 없습니다. 곡을 30초 이상 들으면 기록됩니다.',
              exportJson: 'JSON 내보내기',
              reset: '초기화',
              reallyReset: '정말 초기화할까요?',
              count: function (n) {
                  return n + '회';
              },
              unknown: '알 수 없음',
              hour: '시간',
              minute: '분',
          }
        : {
              button: 'Listening stats',
              title: 'Listening stats',
              today: 'Today',
              week: '7 days',
              month: '30 days',
              all: 'All',
              plays: 'Plays',
              time: 'Listening time',
              tracks: 'Tracks',
              artists: 'Artists',
              topTracks: 'Top tracks',
              topArtists: 'Top artists',
              empty: 'Nothing recorded yet. A track is counted after 30 seconds of listening.',
              exportJson: 'Export JSON',
              reset: 'Reset',
              reallyReset: 'Really reset?',
              count: function (n) {
                  return n + (n === 1 ? ' play' : ' plays');
              },
              unknown: 'Unknown',
              hour: 'h',
              minute: 'm',
          };

    // ---- storage ----

    function emptyDb() {
        return { v: 1, tracks: [], plays: [] };
    }

    function loadDb() {
        try {
            var parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
            if (!parsed || !Array.isArray(parsed.tracks) || !Array.isArray(parsed.plays)) return emptyDb();
            var tracks = parsed.tracks.map(function (t) {
                var track = t && typeof t === 'object' ? t : {};
                return {
                    u: String(track.u || ''),
                    t: String(track.t || ''),
                    a: String(track.a || ''),
                    i: String(track.i || ''),
                };
            });
            var plays = parsed.plays.filter(function (p) {
                return (
                    Array.isArray(p) &&
                    Number.isFinite(p[0]) &&
                    Number.isInteger(p[1]) &&
                    p[1] >= 0 &&
                    p[1] < tracks.length &&
                    Number.isFinite(p[2])
                );
            });
            return { v: 1, tracks: tracks, plays: plays };
        } catch (error) {
            return emptyDb();
        }
    }

    var db = loadDb();
    var indexByUrl = {};
    db.tracks.forEach(function (track, index) {
        if (track.u) indexByUrl[track.u] = index;
    });

    var dirty = false;
    var lastSave = Date.now();

    function save() {
        if (!dirty) return;
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
            dirty = false;
        } catch (error) {
            console.warn('[listening-stats] Could not save:', error);
        }
        lastSave = Date.now();
    }

    function trackIndex(info) {
        var index = indexByUrl[info.url];
        if (index === undefined) {
            index = db.tracks.length;
            db.tracks.push({ u: info.url, t: info.title, a: info.artist, i: info.artwork });
            indexByUrl[info.url] = index;
            dirty = true;
            return index;
        }
        // Metadata can arrive late or change; keep the newest non-empty values.
        var track = db.tracks[index];
        if (info.title && track.t !== info.title) {
            track.t = info.title;
            dirty = true;
        }
        if (info.artist && track.a !== info.artist) {
            track.a = info.artist;
            dirty = true;
        }
        if (info.artwork && track.i !== info.artwork) {
            track.i = info.artwork;
            dirty = true;
        }
        return index;
    }

    // ---- reading the player bar ----

    function parseClock(text) {
        var parts = String(text || '')
            .replace(/[^\d:]/g, '')
            .split(':')
            .filter(function (part) {
                return part !== '';
            });
        if (!parts.length) return null;
        var seconds = 0;
        for (var i = 0; i < parts.length; i++) seconds = seconds * 60 + Number(parts[i]);
        return Number.isFinite(seconds) ? seconds : null;
    }

    function readPlayer() {
        var playButton = document.querySelector('.playControls__play');
        var link = document.querySelector('.playbackSoundBadge__titleLink');
        var artworkEl = document.querySelector('.playbackSoundBadge__avatar .image__lightOutline span');
        var artistEl = document.querySelector('.playbackSoundBadge__lightLink');
        var elapsedEl = document.querySelector('.playbackTimeline__timePassed span:last-child');

        var title = artworkEl ? artworkEl.getAttribute('aria-label') || '' : '';
        if (!title && link) title = link.getAttribute('title') || link.textContent || '';
        var artwork = artworkEl ? artworkEl.style.backgroundImage.replace(/^url\(['"]?|['"]?\)$/g, '') : '';

        return {
            playing: Boolean(playButton && playButton.classList.contains('playing')),
            url: link && link.href ? link.href.split(/[?#]/)[0] : '',
            title: title.trim(),
            artist: artistEl ? artistEl.textContent.trim() : '',
            artwork: /^https:\/\//.test(artwork) ? artwork : '',
            elapsed: elapsedEl ? parseClock(elapsedEl.textContent) : null,
        };
    }

    // ---- sessions ----

    // { url, seconds, entry: the [timestamp, trackIndex, seconds] row once counted, lastElapsed }
    var session = null;
    var lastTick = Date.now();

    function tick() {
        var now = Date.now();
        var dt = Math.max(0, Math.min(2, (now - lastTick) / 1000));
        lastTick = now;

        var info = readPlayer();
        if (!info.url) return;

        var changed = !session || session.url !== info.url;
        // The same track starting over after it was already counted is a new play.
        var repeated =
            !changed &&
            session.entry &&
            info.elapsed !== null &&
            info.elapsed < 3 &&
            session.lastElapsed !== null &&
            session.lastElapsed > info.elapsed + 5;

        if (changed || repeated) {
            save();
            session = { url: info.url, seconds: 0, entry: null, lastElapsed: info.elapsed };
        }
        if (info.elapsed !== null) session.lastElapsed = info.elapsed;
        if (!info.playing) return;

        session.seconds += dt;
        if (!session.entry) {
            if (session.seconds >= MIN_PLAY_SECONDS) {
                session.entry = [now, trackIndex(info), Math.round(session.seconds)];
                db.plays.push(session.entry);
                if (db.plays.length > MAX_PLAYS) db.plays.splice(0, db.plays.length - MAX_PLAYS);
                dirty = true;
                save();
            }
        } else {
            session.entry[1] = trackIndex(info);
            session.entry[2] = Math.round(session.seconds);
            dirty = true;
        }

        if (dirty && now - lastSave >= SAVE_EVERY_MS) save();
    }

    var tickTimer = setInterval(tick, 1000);
    window.addEventListener('pagehide', save);

    // ---- stats ----

    function periodStart(period) {
        var now = new Date();
        if (period === 'today') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        if (period === 'week') return now.getTime() - 7 * DAY_MS;
        if (period === 'month') return now.getTime() - 30 * DAY_MS;
        return 0;
    }

    function compute(period) {
        var since = periodStart(period);
        var byTrack = {};
        var byArtist = {};
        var plays = 0;
        var seconds = 0;

        db.plays.forEach(function (play) {
            if (play[0] < since) return;
            var track = db.tracks[play[1]];
            if (!track) return;
            plays++;
            seconds += play[2];

            var t = byTrack[play[1]] || (byTrack[play[1]] = { track: track, plays: 0, seconds: 0 });
            t.plays++;
            t.seconds += play[2];

            var name = track.a || T.unknown;
            var a = byArtist[name] || (byArtist[name] = { name: name, plays: 0, seconds: 0 });
            a.plays++;
            a.seconds += play[2];
        });

        function ranked(map) {
            return Object.keys(map)
                .map(function (key) {
                    return map[key];
                })
                .sort(function (x, y) {
                    return y.plays - x.plays || y.seconds - x.seconds;
                });
        }

        var tracks = ranked(byTrack);
        var artists = ranked(byArtist);
        return {
            plays: plays,
            seconds: seconds,
            trackCount: tracks.length,
            artistCount: artists.length,
            topTracks: tracks.slice(0, 10),
            topArtists: artists.slice(0, 10),
        };
    }

    function formatDuration(seconds) {
        var minutes = Math.round(seconds / 60);
        var hours = Math.floor(minutes / 60);
        var rest = minutes % 60;
        if (!hours) return rest + T.minute;
        return hours + T.hour + ' ' + rest + T.minute;
    }

    // ---- panel ----

    var PERIODS = [
        ['today', T.today],
        ['week', T.week],
        ['month', T.month],
        ['all', T.all],
    ];
    var period = 'week';
    var confirmingReset = false;
    var statsPanel = null;

    function render() {
        var stats = compute(period);
        var html = '<h3>' + kit.esc(T.title) + '</h3><div class="row tabs">';
        PERIODS.forEach(function (p) {
            html +=
                '<button class="grow' +
                (p[0] === period ? ' on' : '') +
                '" data-period="' +
                kit.esc(p[0]) +
                '">' +
                kit.esc(p[1]) +
                '</button>';
        });
        html += '</div><div class="summary">';
        [
            [T.plays, String(stats.plays)],
            [T.time, formatDuration(stats.seconds)],
            [T.tracks, String(stats.trackCount)],
            [T.artists, String(stats.artistCount)],
        ].forEach(function (cell) {
            html +=
                '<div class="cell"><div class="num">' +
                kit.esc(cell[1]) +
                '</div><div class="muted">' +
                kit.esc(cell[0]) +
                '</div></div>';
        });
        html += '</div>';

        if (!stats.plays) {
            html += '<div class="muted empty">' + kit.esc(T.empty) + '</div>';
        } else {
            html += '<hr><h3>' + kit.esc(T.topTracks) + '</h3>';
            stats.topTracks.forEach(function (item, index) {
                var art = item.track.i
                    ? '<img class="art" alt="" src="' + kit.esc(item.track.i) + '">'
                    : '<span class="art"></span>';
                html +=
                    '<div class="row item"><span class="rank muted">' +
                    (index + 1) +
                    '</span>' +
                    art +
                    '<div class="grow"><div class="cut">' +
                    kit.esc(item.track.t || item.track.u) +
                    '</div><div class="cut muted">' +
                    kit.esc(item.track.a || T.unknown) +
                    '</div></div><span class="muted">' +
                    kit.esc(T.count(item.plays)) +
                    '</span></div>';
            });
            html += '<hr><h3>' + kit.esc(T.topArtists) + '</h3>';
            stats.topArtists.forEach(function (item, index) {
                html +=
                    '<div class="row item"><span class="rank muted">' +
                    (index + 1) +
                    '</span><div class="grow cut">' +
                    kit.esc(item.name) +
                    '</div><span class="muted">' +
                    kit.esc(T.count(item.plays) + ' · ' + formatDuration(item.seconds)) +
                    '</span></div>';
            });
        }

        html +=
            '<hr><div class="row"><button data-act="export">' +
            kit.esc(T.exportJson) +
            '</button><span class="grow"></span><button data-act="reset"' +
            (confirmingReset ? ' class="on"' : '') +
            '>' +
            kit.esc(confirmingReset ? T.reallyReset : T.reset) +
            '</button></div>';

        statsPanel.box.innerHTML = html;
        if (statsPanel.isOpen()) statsPanel.place();
    }

    function exportJson() {
        save();
        var blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'soundcloud-listening-stats.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () {
            URL.revokeObjectURL(url);
        }, 60000);
    }

    function resetAll() {
        db = emptyDb();
        indexByUrl = {};
        session = null;
        dirty = true;
        save();
    }

    var dockButton = kit.button('Stats', T.button, function () {
        if (!statsPanel.isOpen()) {
            confirmingReset = false;
            render();
        }
        statsPanel.toggle();
    });

    statsPanel = kit.panel(
        dockButton,
        '.panel{width:340px}' +
            '.tabs{gap:4px}.tabs button{padding:4px 0;text-align:center}' +
            '.summary{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:10px 0 2px}' +
            '.cell{text-align:center;min-width:0}.num{font-size:15px;font-weight:700;white-space:nowrap}' +
            '.item{margin:5px 0}.rank{width:16px;text-align:right;flex:0 0 auto}' +
            '.art{width:30px;height:30px;border-radius:4px;flex:0 0 auto;object-fit:cover;' +
            'background:rgba(128,128,128,.25);display:block}' +
            '.empty{margin:10px 0}',
        '',
    );

    statsPanel.box.addEventListener('click', function (event) {
        var target = event.target && event.target.closest ? event.target.closest('button') : null;
        if (!target) return;
        var nextPeriod = target.getAttribute('data-period');
        var action = target.getAttribute('data-act');
        if (nextPeriod) {
            period = nextPeriod;
            confirmingReset = false;
            render();
        } else if (action === 'export') {
            confirmingReset = false;
            exportJson();
            render();
        } else if (action === 'reset') {
            if (confirmingReset) {
                confirmingReset = false;
                resetAll();
            } else {
                confirmingReset = true;
            }
            render();
        }
    });

    var mountTimer = kit.keepMounted(dockButton);

    window.__scrpc_cleanup_listening_stats = function () {
        save();
        clearInterval(tickTimer);
        clearInterval(mountTimer);
        window.removeEventListener('pagehide', save);
        statsPanel.destroy();
        kit.removeButton(dockButton);
        delete window.__scrpcListeningStatsLoaded;
        delete window.__scrpc_cleanup_listening_stats;
    };
}

module.exports = {
    onEnable() {
        console.log('Listening Stats enabled');
    },

    onDisable() {
        console.log('Listening Stats disabled');
    },

    contentScript() {
        return '(' + page.toString() + ')();';
    },
};
