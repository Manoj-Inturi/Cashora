// Cashora email service
// Email notifications are temporarily disabled.

const sendRegistrationEmail = async (userEmail, name) => {
  console.log(`Registration email skipped for ${userEmail}`);
};

const sendTransactionEmail = async (userEmail, name, amount, toAccount) => {
  console.log(`Transaction email skipped for ${userEmail}`);
};

const sendTransactionFailureEmail = async (userEmail, name, amount, toAccount) => {
  console.log(`Transaction failure email skipped for ${userEmail}`);
};

module.exports = {
  sendRegistrationEmail,
  sendTransactionEmail,
  sendTransactionFailureEmail,
};