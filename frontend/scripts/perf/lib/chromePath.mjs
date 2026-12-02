// Chrome executable for the headless render, bench and QA scripts. CHROME_PATH overrides the
// per-platform default install location, so Windows and Linux machines can run them too.
const DEFAULT_CHROME = {
  darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  win32: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  linux: "/usr/bin/google-chrome",
};

export function chromePath(env = process.env, platform = process.platform) {
  return env.CHROME_PATH || DEFAULT_CHROME[platform] || DEFAULT_CHROME.linux;
}

export const CHROME = chromePath();
