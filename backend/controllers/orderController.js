const orderService = require('../services/orderService');
const paymentService = require('../services/paymentService');
const settingsService = require('../services/settingsService');
const { asyncHandler } = require('../utils/async');
const { ApiError } = require('../utils/errors');

/* ---------- customer ---------- */

const create = asyncHandler(async (req, res) => {
  const result = await orderService.createOrder(req.customer, req.body, req.ip);
  res.status(result.duplicate ? 200 : 201).json({
    data: result.order,
    duplicate: result.duplicate,
    message: result.duplicate ? 'This order was already received.' : 'Order placed.',
  });
});

const mine = asyncHandler(async (req, res) => {
  res.json(await orderService.listMine(req.customer.id, req.query));
});

const getMine = asyncHandler(async (req, res) => {
  res.json({ data: await orderService.getOrder(req.params.id, req.customer.id) });
});

const cancelMine = asyncHandler(async (req, res) => {
  const data = await orderService.cancelMine(req.customer.id, req.params.id, req.ip);
  res.json({ data, message: 'Order cancelled.' });
});

const submitPaymentProof = asyncHandler(async (req, res) => {
  if (!Buffer.isBuffer(req.body)) {
    throw new ApiError(400, 'Choose a receipt file to upload.', 'missing_file');
  }
  const data = await orderService.submitPaymentProof(
    req.params.id,
    req.customer.id,
    {
      bank_reference: req.query.bank_reference,
      amount: req.query.amount,
      original_name: req.query.filename,
      description: req.query.description,
    },
    req.body,
    req.ip
  );
  res.status(201).json({ data, message: 'Payment proof submitted. Staff will verify it.' });
});

/* Send a stored proof file only when the route has already checked access. */
function sendProofFile(res, proof, download) {
  res.setHeader('Content-Type', proof.mime_type);
  var filename = proof.original_name || ('proof.' + proof.mime_type.split('/')[1].replace('jpeg', 'jpg'));
  if (download) {
    res.setHeader('Content-Disposition', 'attachment; filename="' + String(filename).replace(/"/g, '') + '"');
  } else {
    res.setHeader('Content-Disposition', 'inline; filename="' + String(filename).replace(/"/g, '') + '"');
  }
  res.setHeader('Cache-Control', 'private, no-store');
  res.sendFile(proof.absolute_path);
}

const getMinePaymentProofFile = asyncHandler(async (req, res) => {
  const proof = await orderService.getPaymentProof(req.params.id, req.params.proofId, req.customer.id);
  sendProofFile(res, proof, req.query.download === '1' || req.query.download === 'true');
});

const paymentConfig = asyncHandler(async (req, res) => {
  const bank = await settingsService.bankDetails();
  const delivery = await settingsService.deliverySettings();
  const receipt = await settingsService.receiptSettings();
  res.json({
    data: {
      ...paymentService.status(),
      bank,
      delivery,
      vat: { registered: Boolean(receipt.vat_registered), rate: Number(receipt.vat_rate) || 0 },
      pharmacy: {
        name: receipt.name,
        address: receipt.address,
        phone: receipt.phone || null,
        email: receipt.email || null,
        tin: receipt.tin || null,
        vat_number: receipt.vat_number || null,
        logo_path: receipt.logo_path || null,
      },
    },
  });
});

const pay = asyncHandler(async (req, res) => {
  const order = await orderService.getOrder(req.params.id, req.customer.id);
  const result = await paymentService.initializePayment(order, req.customer);
  res.json({ data: result });
});

const verifyPayment = asyncHandler(async (req, res) => {
  const order = await orderService.getOrder(req.params.id, req.customer.id);
  const latest = order.payments[0];
  if (!latest) return res.json({ paid: false, data: order });
  const result = await paymentService.verifyAndMark(latest.tx_ref);
  const fresh = await orderService.getOrder(req.params.id, req.customer.id);
  return res.json({ paid: result.paid, data: fresh });
});

/* ---------- staff ---------- */

const list = asyncHandler(async (req, res) => {
  res.json(await orderService.listAll(req.query));
});

const get = asyncHandler(async (req, res) => {
  res.json({ data: await orderService.getOrder(req.params.id) });
});

const updateStatus = asyncHandler(async (req, res) => {
  const data = await orderService.updateStatus(
    req.params.id,
    req.body.action,
    req.body.note,
    req.staff,
    req.ip
  );
  res.json({ data, message: 'Order updated.' });
});

const listPaymentProofs = asyncHandler(async (req, res) => {
  const data = await orderService.listPaymentProofs(req.params.id);
  res.json({ data });
});

const listAllPaymentProofs = asyncHandler(async (req, res) => {
  const data = await orderService.listAllPaymentProofs(req.query);
  res.json(data);
});

const getPaymentProofFile = asyncHandler(async (req, res) => {
  const proof = await orderService.getPaymentProof(req.params.id, req.params.proofId);
  sendProofFile(res, proof, req.query.download === '1' || req.query.download === 'true');
});

const verifyPaymentProof = asyncHandler(async (req, res) => {
  const data = await orderService.verifyPaymentProof(req.params.id, req.params.proofId, req.staff, req.ip);
  res.json({ data, message: 'Payment verified.' });
});

const rejectPaymentProof = asyncHandler(async (req, res) => {
  const data = await orderService.rejectPaymentProof(req.params.id, req.params.proofId, req.body.note, req.staff, req.ip);
  res.json({ data, message: 'Payment proof rejected.' });
});

const updateDelivery = asyncHandler(async (req, res) => {
  const data = await orderService.updateDelivery(req.params.id, req.body, req.staff, req.ip);
  res.json({ data, message: 'Delivery details saved.' });
});

/* ---------- payment webhook (called by Chapa) ---------- */

const chapaWebhook = asyncHandler(async (req, res) => {
  const result = await paymentService.handleChapaWebhook(req.body);
  res.json(result);
});

module.exports = {
  create,
  mine,
  getMine,
  cancelMine,
  submitPaymentProof,
  paymentConfig,
  pay,
  verifyPayment,
  list,
  get,
  updateStatus,
  listPaymentProofs,
  listAllPaymentProofs,
  getMinePaymentProofFile,
  getPaymentProofFile,
  verifyPaymentProof,
  rejectPaymentProof,
  updateDelivery,
  chapaWebhook,
};
