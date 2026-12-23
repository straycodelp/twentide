/** The system's variables a process needs to run; none of the service's, which may hold secrets. */
const KEPT_ENV = ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'TZ', 'LANG'];

export const childEnv = (): NodeJS.ProcessEnv => Object.fromEntries(KEPT_ENV.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]]])));
