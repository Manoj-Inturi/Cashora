require('dotenv').config();
const nodemailer = require('nodemailer');

const emailConfigured = Boolean(
  process.env.EMAIL_USER &&
  process.env.CLIENT_ID &&
  process.env.CLIENT_SECRET &&
  process.env.REFRESH_TOKEN
);

const transporter = emailConfigured
  ? nodemailer.createTransport({
      service: 'gmail',
      auth: {
        type: 'OAuth2',
        user: process.env.EMAIL_USER,
        clientId: process.env.CLIENT_ID,
        clientSecret: process.env.CLIENT_SECRET,
        refreshToken: process.env.REFRESH_TOKEN,
      },
    })
  : null;

if (transporter) {
  transporter.verify((error) => {
    if (error) {
      console.error('Email server connection failed:', error.message);
    } else {
      console.log('Email server is ready to send messages');
    }
  });
} else {
  console.log('Email notifications disabled.');
}

const sendEmail = async (to, subject, text, html) => {
  if (!transporter) {
    console.log(`Email skipped for ${to}: notifications disabled.`);
    return;
  }

  try {
    const info = await transporter.sendMail({
      from: `"Cashora" <${process.env.EMAIL_USER}>`,
      to,
      subject,
      text,
      html,
    });

    console.log('Message sent:', info.messageId);
  } catch (error) {
    console.error('Error sending email:', error.message);
  }
};

const sendTransactionFailureEmail = async (userEmail, name, amount, toAccount) => {
  console.log(
    `Transaction failure notification skipped for ${userEmail}. Email notifications are optional.`
  );
};

module.exports = {
  sendRegistrationEmail,
  sendTransactionEmail,
  sendTransactionFailureEmail,
};