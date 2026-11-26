// The paywall offered as a sheet while the user has access ("Upgrade" during
// the trial). A route of its own, separate from the required `paywall`, so the
// gate can close the required one the moment access arrives: see _layout.tsx.
export { default } from './paywall';
