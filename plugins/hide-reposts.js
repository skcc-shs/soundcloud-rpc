/**
 * @name Hide Reposts
 * @author soundcloud-rpc
 * @version 1.0.0
 * @description Hides reposted tracks and playlists in your feed so only original uploads remain. Profile pages are left alone.
 * @license MIT
 */

// Everything in page() runs inside the SoundCloud page. It is serialised with
// toString(), so it must not reference anything outside its own body.
function page() {
    if (window.__scrpcHideRepostsLoaded) return;
    window.__scrpcHideRepostsLoaded = true;

    var ROOT_CLASS = 'scrpc-hide-reposts';
    var FEED_PATHS = /^\/(feed|stream)\/?$/;

    var style = document.createElement('style');
    style.id = 'scrpc-hide-reposts-style';
    style.textContent =
        'html.' +
        ROOT_CLASS +
        ' .soundList__item:has(.soundContext__repost),' +
        'html.' +
        ROOT_CLASS +
        ' .soundList__item:has(.soundContext [class*="epost"])' +
        '{display:none !important}';
    document.head.appendChild(style);

    function tick() {
        var onFeed = FEED_PATHS.test(location.pathname);
        document.documentElement.classList.toggle(ROOT_CLASS, onFeed);
        if (!onFeed) return;
        // With reposts hidden the list can end above the fold, where SoundCloud's
        // lazy loader never fires. Nudge it while the page is short.
        var root = document.documentElement;
        if (root.scrollHeight - window.innerHeight - window.scrollY < 400) {
            window.dispatchEvent(new Event('scroll'));
        }
    }

    var timer = setInterval(tick, 1000);
    tick();

    window.__scrpc_cleanup_hide_reposts = function () {
        clearInterval(timer);
        style.remove();
        document.documentElement.classList.remove(ROOT_CLASS);
        delete window.__scrpcHideRepostsLoaded;
        delete window.__scrpc_cleanup_hide_reposts;
    };
}

module.exports = {
    onEnable() {
        console.log('Hide Reposts enabled');
    },

    onDisable() {
        console.log('Hide Reposts disabled');
    },

    contentScript() {
        return '(' + page.toString() + ')();';
    },
};
