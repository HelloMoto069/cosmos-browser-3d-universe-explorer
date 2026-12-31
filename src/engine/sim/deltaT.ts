import { DeltaT_EspenakMeeus } from 'astronomy-engine';
import { insideData } from './dataRange';

/** Dynamical minus universal time, in days, at `ut` days since J2000. */
export const deltaTDays = (ut: number): number => DeltaT_EspenakMeeus(insideData(ut)) / 86_400;
