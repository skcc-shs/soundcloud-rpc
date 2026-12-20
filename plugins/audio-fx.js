/**
 * @name Audio FX
 * @author soundcloud-rpc
 * @version 1.0.0
 * @description Volume leveling (evens out loud and quiet tracks) and a 5-band equalizer with presets, from an FX button in the player bar.
 * @license MIT
 */

// Everything in page() runs inside the SoundCloud page. It is serialised with
// toString(), so it must not reference anything outside its own body.
function page() {
    if (window.__scrpcAudioFxLoaded) return;
    window.__scrpcAudioFxLoaded = true;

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

    var STORAGE_KEY = 'scrpc-audio-fx';
    var BANDS = [
        { freq: 60, type: 'lowshelf', label: '60' },
        { freq: 230, type: 'peaking', label: '230' },
        { freq: 910, type: 'peaking', label: '910' },
        { freq: 3600, type: 'peaking', label: '3.6k' },
        { freq: 14000, type: 'highshelf', label: '14k' },
    ];
    var PRESETS = {
        flat: [0, 0, 0, 0, 0],
        bass: [7, 4, 0, 0, 0],
        treble: [0, 0, 0, 3, 6],
        vocal: [-2, 0, 3, 3, 0],
        v: [5, 2, -1, 2, 5],
    };
    var MIN_TARGET = -20;
    var MAX_TARGET = -10;
    var DEFAULT_TARGET = -14;
    var MAX_GAIN = 12;

    var ko = /^ko/i.test(navigator.language || '');
    var T = ko
        ? {
              title: '오디오 FX',
              norm: '볼륨 평준화',
              target: '목표',
              eq: '이퀄라이저',
              presets: { flat: '플랫', bass: '베이스', treble: '고음', vocal: '보컬', v: 'V' },
              applied: '적용 중',
              waiting: '곡을 재생하면 적용됩니다',
              blocked: '이 스트림 형식에는 적용할 수 없습니다',
              off: '꺼짐',
          }
        : {
              title: 'Audio FX',
              norm: 'Volume leveling',
              target: 'Target',
              eq: 'Equalizer',
              presets: { flat: 'Flat', bass: 'Bass', treble: 'Treble', vocal: 'Vocal', v: 'V' },
              applied: 'Applied',
              waiting: 'Play a track to apply',
              blocked: 'Cannot be applied to this stream',
              off: 'Off',
          };

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function readSettings() {
        var parsed = {};
        try {
            parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
        } catch (error) {
            parsed = {};
        }
        var target = Number(parsed.target);
        var gains = Array.isArray(parsed.gains) ? parsed.gains : [];
        return {
            // Leveling is what the plugin is installed for, so it starts on.
            norm: parsed.norm !== false,
            eq: parsed.eq === true,
            target: Number.isFinite(target) ? clamp(Math.round(target), MIN_TARGET, MAX_TARGET) : DEFAULT_TARGET,
            gains: BANDS.map(function (_band, index) {
                var gain = Number(gains[index]);
                return Number.isFinite(gain) ? clamp(Math.round(gain), -MAX_GAIN, MAX_GAIN) : 0;
            }),
        };
    }

    var state = readSettings();

    function saveSettings() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch (error) {
            console.warn('[audio-fx] Could not save settings:', error);
        }
    }

    function wanted() {
        return state.norm || state.eq;
    }

    // ---- audio graph ----

    // createMediaElementSource works once per element for the life of the page, so the
    // context and the element sources outlive this script (disable/enable, re-injection).
    var graph = window.__scrpcAudioFxGraph;
    if (!graph) {
        graph = { ctx: null, input: null, sources: new WeakMap(), failed: new WeakSet() };
        window.__scrpcAudioFxGraph = graph;
    }

    var active = true;
    var nodes = null;
    var media = new Set();
    var blocked = false;
    var meanSquare = 0;
    var sampleBuffer = null;

    function resume() {
        if (graph.ctx && graph.ctx.state === 'suspended') {
            graph.ctx.resume().catch(function () {});
        }
    }

    function ensureContext() {
        if (graph.ctx) return true;
        var Ctor = window.AudioContext || window.webkitAudioContext;
        if (!Ctor) return false;
        graph.ctx = new Ctor({ latencyHint: 'playback' });
        graph.input = graph.ctx.createGain();
        graph.input.connect(graph.ctx.destination);
        return true;
    }

    function buildNodes() {
        if (nodes || !graph.ctx) return;
        var ctx = graph.ctx;
        var limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -1.5;
        limiter.knee.value = 0;
        limiter.ratio.value = 20;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.15;
        var analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        nodes = {
            pre: ctx.createGain(),
            filters: BANDS.map(function (band) {
                var filter = ctx.createBiquadFilter();
                filter.type = band.type;
                filter.frequency.value = band.freq;
                if (band.type === 'peaking') filter.Q.value = 1;
                return filter;
            }),
            analyser: analyser,
            agc: ctx.createGain(),
            limiter: limiter,
        };
        sampleBuffer = new Float32Array(analyser.fftSize);
    }

    function applyParams() {
        if (!nodes) return;
        var maxBoost = 0;
        nodes.filters.forEach(function (filter, index) {
            filter.gain.value = state.gains[index];
            maxBoost = Math.max(maxBoost, state.gains[index]);
        });
        nodes.pre.gain.value = Math.pow(10, (-0.5 * maxBoost) / 20);
        if (!state.norm) {
            nodes.agc.gain.cancelScheduledValues(graph.ctx.currentTime);
            nodes.agc.gain.value = 1;
            meanSquare = 0;
        }
    }

    function rewire() {
        if (!graph.ctx || !graph.input) return;
        var ctx = graph.ctx;
        try {
            graph.input.disconnect();
        } catch (error) {}
        if (nodes) {
            [nodes.pre, nodes.analyser, nodes.agc, nodes.limiter].concat(nodes.filters).forEach(function (node) {
                try {
                    node.disconnect();
                } catch (error) {}
            });
        }
        if (!active || !wanted()) {
            graph.input.connect(ctx.destination);
            return;
        }
        buildNodes();
        applyParams();
        var tail = graph.input;
        if (state.eq) {
            tail.connect(nodes.pre);
            tail = nodes.pre;
            nodes.filters.forEach(function (filter) {
                tail.connect(filter);
                tail = filter;
            });
        }
        if (state.norm) {
            tail.connect(nodes.analyser);
            tail.connect(nodes.agc);
            tail = nodes.agc;
        }
        tail.connect(nodes.limiter);
        nodes.limiter.connect(ctx.destination);
    }

    function tryAttach(element) {
        if (graph.sources.has(element)) return true;
        if (graph.failed.has(element)) return false;
        var src = element.currentSrc || element.src || '';
        // Web Audio outputs silence for a cross-origin src without CORS; only route MSE/blob streams.
        if (src.indexOf('blob:') !== 0 && !element.srcObject) {
            if (src) blocked = true;
            return false;
        }
        try {
            var hadContext = Boolean(graph.ctx);
            if (!ensureContext()) return false;
            var source = graph.ctx.createMediaElementSource(element);
            source.connect(graph.input);
            graph.sources.set(element, source);
            element.addEventListener('play', resume);
            blocked = false;
            if (!hadContext || !nodes) rewire();
            resume();
            return true;
        } catch (error) {
            graph.failed.add(element);
            console.warn('[audio-fx] Could not attach to audio element:', error);
            return false;
        }
    }

    function seen(element) {
        if (!element || element.tagName !== 'AUDIO') return;
        if (!media.has(element)) {
            if (media.size >= 8) media.delete(media.values().next().value);
            media.add(element);
        }
        if (wanted() && !graph.sources.has(element)) tryAttach(element);
    }

    function attachAll() {
        if (!wanted()) return;
        document.querySelectorAll('audio').forEach(seen);
        media.forEach(tryAttach);
    }

    function attachedCount() {
        var count = 0;
        media.forEach(function (element) {
            if (graph.sources.has(element)) count++;
        });
        return count;
    }

    // ---- media capture ----

    // SoundCloud's player <audio> is never added to the DOM, so catch it when the page uses it.
    var proto = window.HTMLMediaElement && window.HTMLMediaElement.prototype;
    var restores = [];

    function installHooks() {
        if (!proto) return;
        ['play', 'pause'].forEach(function (name) {
            var descriptor = Object.getOwnPropertyDescriptor(proto, name);
            if (!descriptor || typeof descriptor.value !== 'function' || descriptor.configurable === false) return;
            var original = descriptor.value;
            var patched = function () {
                if (active) seen(this);
                return original.apply(this, arguments);
            };
            try {
                Object.defineProperty(proto, name, Object.assign({}, descriptor, { value: patched }));
            } catch (error) {
                return;
            }
            restores.push(function () {
                var current = Object.getOwnPropertyDescriptor(proto, name);
                if (current && current.value === patched) Object.defineProperty(proto, name, descriptor);
            });
        });

        var time = Object.getOwnPropertyDescriptor(proto, 'currentTime');
        if (time && time.get && time.configurable !== false) {
            var originalGet = time.get;
            var getter = function () {
                if (active) seen(this);
                return originalGet.call(this);
            };
            try {
                Object.defineProperty(proto, 'currentTime', Object.assign({}, time, { get: getter }));
                restores.push(function () {
                    var current = Object.getOwnPropertyDescriptor(proto, 'currentTime');
                    if (current && current.get === getter) Object.defineProperty(proto, 'currentTime', time);
                });
            } catch (error) {}
        }
    }

    // ---- leveling ----

    function agcTick() {
        if (!active || !state.norm || !nodes || !graph.ctx || graph.ctx.state !== 'running') return;
        nodes.analyser.getFloatTimeDomainData(sampleBuffer);
        var sum = 0;
        for (var i = 0; i < sampleBuffer.length; i++) sum += sampleBuffer[i] * sampleBuffer[i];
        var current = sum / sampleBuffer.length;
        if (current < 1e-5) return;
        meanSquare = meanSquare ? meanSquare * 0.92 + current * 0.08 : current;
        var gainDb = clamp(state.target - 10 * Math.log10(meanSquare), -12, 12);
        nodes.agc.gain.setTargetAtTime(Math.pow(10, gainDb / 20), graph.ctx.currentTime, 0.8);
    }

    // ---- UI ----

    function formatDb(value) {
        return (value > 0 ? '+' : '') + value + ' dB';
    }

    var panel = null;
    var dockButton = kit.button('FX', T.title, function () {
        panel.toggle();
        updateUi();
    });

    var presetHtml = Object.keys(PRESETS)
        .map(function (key) {
            return '<button data-preset="' + key + '">' + kit.esc(T.presets[key]) + '</button>';
        })
        .join('');
    var bandHtml = BANDS.map(function (band, index) {
        return (
            '<div class="row"><span class="muted band">' +
            kit.esc(band.label) +
            '</span><input type="range" data-band="' +
            index +
            '" min="' +
            -MAX_GAIN +
            '" max="' +
            MAX_GAIN +
            '" step="1"><span class="muted value" data-value="' +
            index +
            '"></span></div>'
        );
    }).join('');

    panel = kit.panel(
        dockButton,
        '.band{width:30px}.value{width:44px;text-align:right;font-variant-numeric:tabular-nums}' +
            '.presets button{padding:4px 7px}label{cursor:pointer}.status{margin-top:8px}',
        '<h3>' +
            kit.esc(T.title) +
            '</h3><label class="row"><input type="checkbox" class="norm"><span class="grow">' +
            kit.esc(T.norm) +
            '</span></label><div class="row"><span class="muted band">' +
            kit.esc(T.target) +
            '</span><input type="range" class="target" min="' +
            MIN_TARGET +
            '" max="' +
            MAX_TARGET +
            '" step="1"><span class="muted value target-value"></span></div><hr>' +
            '<label class="row"><input type="checkbox" class="eq"><span class="grow">' +
            kit.esc(T.eq) +
            '</span></label><div class="row wrap presets">' +
            presetHtml +
            '</div>' +
            bandHtml +
            '<div class="muted status"></div>',
    );

    var ui = {
        norm: panel.root.querySelector('.norm'),
        target: panel.root.querySelector('.target'),
        targetValue: panel.root.querySelector('.target-value'),
        eq: panel.root.querySelector('.eq'),
        status: panel.root.querySelector('.status'),
        bands: Array.from(panel.root.querySelectorAll('[data-band]')),
        values: Array.from(panel.root.querySelectorAll('[data-value]')),
        presets: Array.from(panel.root.querySelectorAll('[data-preset]')),
    };

    function updateUi() {
        kit.setActive(dockButton, wanted());
        ui.norm.checked = state.norm;
        ui.eq.checked = state.eq;
        ui.target.value = String(state.target);
        ui.targetValue.textContent = state.target + ' dB';
        ui.bands.forEach(function (slider, index) {
            slider.value = String(state.gains[index]);
            ui.values[index].textContent = formatDb(state.gains[index]);
        });
        ui.presets.forEach(function (button) {
            var preset = PRESETS[button.getAttribute('data-preset')];
            var same = preset.every(function (gain, index) {
                return gain === state.gains[index];
            });
            button.classList.toggle('on', same);
        });
        if (!wanted()) ui.status.textContent = T.off;
        else if (attachedCount() > 0) ui.status.textContent = T.applied;
        else ui.status.textContent = blocked ? T.blocked : T.waiting;
    }

    function commit() {
        saveSettings();
        attachAll();
        rewire();
        resume();
        updateUi();
    }

    ui.norm.addEventListener('change', function () {
        state.norm = ui.norm.checked;
        commit();
    });
    ui.eq.addEventListener('change', function () {
        state.eq = ui.eq.checked;
        commit();
    });
    ui.target.addEventListener('input', function () {
        state.target = clamp(Math.round(Number(ui.target.value)), MIN_TARGET, MAX_TARGET);
        saveSettings();
        updateUi();
    });
    ui.bands.forEach(function (slider, index) {
        slider.addEventListener('input', function () {
            state.gains[index] = clamp(Math.round(Number(slider.value)), -MAX_GAIN, MAX_GAIN);
            saveSettings();
            applyParams();
            updateUi();
        });
    });
    ui.presets.forEach(function (button) {
        button.addEventListener('click', function () {
            state.gains = PRESETS[button.getAttribute('data-preset')].slice();
            // Picking a non-flat preset is a request to hear it.
            if (!state.eq && button.getAttribute('data-preset') !== 'flat') state.eq = true;
            commit();
        });
    });

    function onUserGesture() {
        resume();
    }
    document.addEventListener('pointerdown', onUserGesture, true);
    document.addEventListener('keydown', onUserGesture, true);

    installHooks();
    attachAll();
    rewire();
    updateUi();

    var agcTimer = setInterval(agcTick, 250);
    var statusTimer = setInterval(function () {
        if (panel.isOpen()) updateUi();
    }, 1000);
    var mountTimer = kit.keepMounted(dockButton);

    window.__scrpc_cleanup_audio_fx = function () {
        active = false;
        restores.forEach(function (restore) {
            try {
                restore();
            } catch (error) {}
        });
        restores = [];
        clearInterval(agcTimer);
        clearInterval(statusTimer);
        clearInterval(mountTimer);
        document.removeEventListener('pointerdown', onUserGesture, true);
        document.removeEventListener('keydown', onUserGesture, true);
        media.forEach(function (element) {
            element.removeEventListener('play', resume);
        });
        media.clear();
        // Sources stay connected to graph.input; route it straight to the speakers.
        rewire();
        nodes = null;
        panel.destroy();
        kit.removeButton(dockButton);
        delete window.__scrpcAudioFxLoaded;
        delete window.__scrpc_cleanup_audio_fx;
    };
}

module.exports = {
    onEnable() {
        console.log('Audio FX enabled');
    },

    onDisable() {
        console.log('Audio FX disabled');
    },

    contentScript() {
        return '(' + page.toString() + ')();';
    },
};
