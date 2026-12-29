// createQueue({ leaseMs, backoffMs }) -> { enqueue, reserve, ack, fail, inspect, stats }
function createQueue() {
  throw new Error('not implemented');
}

module.exports = { createQueue };
