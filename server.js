require("dotenv").config();
const express = require("express");
const { createApp } = require("./src/create-app");

const app = createApp();

if (process.env.VERCEL !== "1") {
  const port = process.env.PORT || 3000;
  app.listen(port, () => {
    console.log(`Morikaa running on port ${port}`);
  });
}

module.exports = app;
