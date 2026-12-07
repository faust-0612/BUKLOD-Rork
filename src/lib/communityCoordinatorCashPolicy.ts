export const COORDINATOR_REFERRAL_TARGET_CENTAVOS=3000;
export const COORDINATOR_TERRITORY_CENTAVOS={BARANGAY:100,MUNICIPALITY_CITY:50,PROVINCE:30} as const;
export function coordinatorReferralIncrement(canonicalCentavos:number):number {
 if(!Number.isSafeInteger(canonicalCentavos)||canonicalCentavos<0||canonicalCentavos>COORDINATOR_REFERRAL_TARGET_CENTAVOS)throw new RangeError('Manual reconciliation required');
 return COORDINATOR_REFERRAL_TARGET_CENTAVOS-canonicalCentavos;
}
