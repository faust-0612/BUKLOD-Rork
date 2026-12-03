// Mandatory version policy is UI rollout control, not authorization.
export const MAIN_ANDROID_PACKAGE = 'org.mzbministry.buklod';
export function usesScopedMainPolicy(platform: string, packageName: string | undefined, environment: string): boolean {
  return platform === 'android' && packageName === MAIN_ANDROID_PACKAGE && environment === 'production';
}
export function runtimePolicyMissing(error: {code?: string} | null): boolean {
  return error?.code === 'PGRST202' || error?.code === '42883';
}
