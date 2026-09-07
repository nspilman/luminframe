# Essentia.js audio detection

This integration pins `essentia.js` 0.1.3 from https://github.com/MTG/essentia.js.
The library and its bundled Essentia WebAssembly backend are licensed under AGPL-3.0;
the upstream license is preserved in `third_party/essentia/LICENSE`.
Copyright Music Technology Group, Universitat Pompeu Fabra.

Algorithms used: SuperFluxExtractor (including library novelty and peak picking) and
LowPass. SuperFlux reference: Böck and Widmer, “Maximum Filter Vibrato Suppression for
Onset Detection,” DAFx 2013. https://essentia.upf.edu/reference/std_SuperFluxExtractor.html

The existing project package's ISC field does not relicense Essentia. Distribution of
the integrated application must account for the dependency's AGPL terms; contact MTG
about alternative licensing if needed. No public deployment was performed here.
