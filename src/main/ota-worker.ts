import { parentPort, workerData } from 'node:worker_threads'
import { planDelta, assembleDelta } from './ota.ts'

const { base, target, plan, patch, temp } = workerData
const job = plan ? assembleDelta(base, target, plan, patch, temp) : planDelta(base, target)
job.then(
  (result) => parentPort!.postMessage(result),
  () => {
    process.exitCode = 1
  },
)
