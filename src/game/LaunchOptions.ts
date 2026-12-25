export type DelegatePreference = 'auto' | 'GPU' | 'CPU';

export interface LaunchOptions {
  lite: boolean;
  delegate: DelegatePreference;
}

/** URL switches used for on-site performance testing.
 *  ?lite=1 enables the low-performance renderer mode.
 *  ?delegate=cpu forces CPU inference; ?delegate=gpu forces a GPU attempt; default auto probes first. */
export function parseLaunchOptions(search: string): LaunchOptions {
  const params = new URLSearchParams(search);
  const lite = params.get('lite');
  const delegateParam = (params.get('delegate') ?? '').toLowerCase();
  const delegate: DelegatePreference = delegateParam === 'cpu' ? 'CPU' : delegateParam === 'gpu' ? 'GPU' : 'auto';
  return { lite: lite === '1' || lite === 'true', delegate };
}
