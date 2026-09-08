import { transientSensitivity, transientThresholds } from './settings'
test('neutral matches existing SuperFlux calibration and higher sensitivity lowers both thresholds', () => {
 expect(transientThresholds(1)).toEqual({ratioThreshold:16,threshold:.05})
 expect(transientThresholds(4)).toEqual({ratioThreshold:4,threshold:.0125})
 expect(transientThresholds(.25)).toEqual({ratioThreshold:64,threshold:.2})
 expect(transientSensitivity(NaN)).toBe(1)
 expect(transientSensitivity(100)).toBe(4)
})
