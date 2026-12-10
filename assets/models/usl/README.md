# Shipped sign recognition model

Empty until staff ship a model. A model trained on a staff laptop (Staff tools → Train model)
can be exported as three files:

- `echosign-usl.json`
- `echosign-usl.weights.bin`
- `echosign-usl.meta.json` (signs, sample counts, accuracy, feature version)

Put all three here, run `bash tools/list-assets.sh`, and commit. Devices that have not trained
their own model then use this one. A model trained or imported on a device always comes first.

The model is only used for signs that meet the readiness rules in `js/ml/readiness.js`
(enough samples, at least 2 signers, 80%+ accuracy on held-out samples). It contains no
video and no recordings: only the numbers the network learned.
