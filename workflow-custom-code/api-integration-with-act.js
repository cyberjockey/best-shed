const axios = require("axios");

function buildMultipartBody(filename, fileBuffer, boundary) {
  return (
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
    `Content-Type: application/octet-stream\r\n\r\n` +
    fileBuffer.toString("latin1") + // Binary content as latin1 string
    `\r\n--${boundary}\r\n` +
    `Content-Disposition: form-data; name="folderPath"\r\n\r\n` +
    "actFile\r\n" + // Target folder in HubSpot Files
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="options"\r\n\r\n` +
    `{"access":"PUBLIC_INDEXABLE"}\r\n` + // Options as JSON string, mandatory "access" property
    `--${boundary}--\r\n`
  );
}

exports.main = async (event, callback) => {
  const CLIENT_ID = process.env.clientId;
  const CLIENT_SECRET = process.env.clientSecret;
  const HUBSPOT_PRIVATE_APP_TOKEN = process.env.hubspotApiKey;

  const email = event.inputFields["email"];
  const firstName = event.inputFields["firstname"];
  const lastName = event.inputFields["lastname"];
  const phone = event.inputFields["phone"];
  const company = event.inputFields["company"];
  const streetNumber = "";
  const streetName = event.inputFields["address"];
  const suburb = "";
  const state = event.inputFields["state"];
  const county = event.inputFields["country"];
  const postcode = event.inputFields["zip"];
  const span = event.inputFields["width"];
  const height = event.inputFields["height"];
  const length = event.inputFields["length"];

  console.log("INPUT FIELDS:", { email, firstName, lastName, phone });

  try {
    // Get OAuth2 token from ACT identity service
    const tokenResponse = await axios.post(
      "https://identity.actbuildingsystems.com/connect/token",
      new URLSearchParams({
        grant_type: "client_credentials",
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
      }).toString(),
      { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
    );

    const accessToken = tokenResponse.data.access_token;

    // Create ACT order payload
    const payload = {
      clientId: "BST",
      distributorId: "BSHD",
      customerInfo: {
        firstName,
        lastName,
        email,
        phone,
        company: company || "null",
        siteAddress: {
          streetNumber: streetNumber || "null",
          streetName: streetName || "null",
          suburb: suburb || "null",
          state: state || "null",
          country: county || "null",
          postcode: postcode || "null",
        },
      },
      buildingSpec: {
        templateType: "gable",
        span,
        length,
        wallHeight: height,
        roofPitch: 0,
      },
      isLead: true,
    };

    // Post order to ACT service
    const response = await axios.post(
      "https://order-service.actbuildingsystems.com/Api/ActFile/Create",
      payload,
      { headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" } }
    );

    const data = response.data;

    // Prepare .act file content buffer
    const fileContentString = JSON.stringify(data.fileContent || {}, null, 2);
    const fileBuffer = Buffer.from(fileContentString, "utf-8");
    const filename = `Building_${data.leadId || "unknown"}.act`;

    // Multipart/form-data boundary string
    const boundary = "----WebKitFormBoundary7MA4YWxkTrZu0gW";

    // Build the multipart request body with file, folderPath, and options with access
    const multipartBody = buildMultipartBody(filename, fileBuffer, boundary);

    // Upload the .act file to HubSpot Files API into 'actFile' folder
    const uploadResponse = await axios.post(
      "https://api.hubapi.com/filemanager/api/v3/files/upload",
      multipartBody,
      {
        headers: {
          Authorization: `Bearer ${HUBSPOT_PRIVATE_APP_TOKEN}`,
          "Content-Type": `multipart/form-data; boundary=${boundary}`,
        },
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
      }
    );

    const fileUrl = uploadResponse.data.objects[0].url;

    // Callback with all output fields plus downloadable file URL
    callback({
      outputFields: {
        email,
        leadId: data.leadId?.toString() || "",
        jobNumber: data.jobNumber || "",
        baseJobNumber: data.baseJobNumber?.toString() || "",
        fileDownloadCode: data.fileDownloadCode || "",

        salesPersonId: data.fileContent?.salespersonId || "",
        templateType: data.fileContent?.jobDetails?.originalTemplateNickname || "",
        distributorId: data.fileContent?.jobDetails?.distributorId || "",
        distributorName: data.fileContent?.jobDetails?.distributorName || "",
        groupType: data.fileContent?.jobDetails?.groupType || "",
        clientId: data.fileContent?.jobDetails?.clientId || "",

        width: data.fileContent?.buildingSpecification?.width?.toString() || "",
        height: data.fileContent?.buildingSpecification?.height?.toString() || "",
        length: data.fileContent?.buildingSpecification?.length?.toString() || "",

        customerFullName: `${data.fileContent?.customerInformation?.firstName || ""} ${data.fileContent?.customerInformation?.lastName || ""}`.trim(),
        customerEmail: data.fileContent?.customerInformation?.email || "",
        customerPhone: data.fileContent?.customerInformation?.phone || "",

        fileDownloadUrl: fileUrl,
        responseRaw: JSON.stringify(data),
      },
    });
  } catch (error) {
    console.error("Error:", error.response?.data || error.message);
    callback({
      outputFields: {
        email,
        error: JSON.stringify(error.response?.data || error.message),
      },
    });
  }
};
