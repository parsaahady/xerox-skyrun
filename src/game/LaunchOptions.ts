export interface LaunchOptions {
  lite: boolean;
}

/** URL switches used for on-site performance testing. ?lite=1 enables the low-performance renderer mode. */
export function parseLaunchOptions(search: string): LaunchOptions {
  const params = new URLSearchParams(search);
  const lite = params.get('lite');
  return { lite: lite === '1' || lite === 'true' };
}
