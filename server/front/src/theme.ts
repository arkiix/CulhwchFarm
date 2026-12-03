export type Theme = 'system' | 'light' | 'dark';

const storageKey = 'theme';
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
const savedTheme = localStorage.getItem(storageKey);
let theme: Theme = savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : 'system';

function applyTheme() {
    document.documentElement.dataset.theme = theme === 'system'
        ? (systemTheme.matches ? 'dark' : 'light')
        : theme;
}

export function initTheme() {
    applyTheme();
    systemTheme.addEventListener('change', applyTheme);
}

export function getTheme() {
    return theme;
}

export function setTheme(value: Theme) {
    theme = value;
    applyTheme();

    if (value === 'system') {
        localStorage.removeItem(storageKey);
    } else {
        localStorage.setItem(storageKey, value);
    }
}
