const Hubspot = require('@hubspot/api-client');

exports.main = async function (context, sendResponse) {
  try {
    if (!context.body) {
      return sendResponse({
        statusCode: 400,
        body: JSON.stringify({ error: 'Missing request body' }),
      });
    }

    let input;
    try {
      input = typeof context.body === 'string' ? JSON.parse(context.body) : context.body;
    } catch (parseError) {
      return sendResponse({
        statusCode: 400,
        body: JSON.stringify({ error: 'Invalid JSON payload', details: parseError.message }),
      });
    }

    // Always treat as array
    const items = Array.isArray(input) ? input : [input];

    const accessToken = process.env.HUBSPOT_PRIVATE_APP_ACCESS_TOKEN;
    if (!accessToken) {
      return sendResponse({
        statusCode: 500,
        body: JSON.stringify({ error: 'Access token is not configured' }),
      });
    }

    const hubspotClient = new Hubspot.Client({ accessToken });

    function getCaseInsensitive(obj, key) {
      const found = Object.keys(obj).find((k) => k.toLowerCase() === key.toLowerCase());
      return found ? obj[found] : undefined;
    }

    async function findContactByEmail(email) {
      const searchResponse = await hubspotClient.crm.contacts.searchApi.doSearch({
        filterGroups: [
          {
            filters: [{ propertyName: 'email', operator: 'EQ', value: email }],
          },
        ],
        properties: ['email'],
        limit: 1,
      });
      return searchResponse.results.length > 0 ? searchResponse.results[0] : null;
    }

    for (const data of items) {
      // Accept both lowerCamel and Pascal case, fallback to undefined if neither provided
      let quoteResponsesRaw = getCaseInsensitive(data, 'quoteQuestionResponses');
      // Convert array to newline-separated string
      let quoteResponsesStr = Array.isArray(quoteResponsesRaw)
        ? quoteResponsesRaw.map(v => typeof v === 'object' ? JSON.stringify(v) : v).join('\n')
        : (quoteResponsesRaw || '');

      // Repeat for other array fields if needed (add more as you require)
      let buildingDescriptionRaw = getCaseInsensitive(data, 'buildingDescription');
      let buildingDescriptionStr = (typeof buildingDescriptionRaw === 'object' && buildingDescriptionRaw !== null)
        ? JSON.stringify(buildingDescriptionRaw, null, 2)
        : (buildingDescriptionRaw || '');

      const contactProperties = {
        email: getCaseInsensitive(data, 'emailAddress'),
        firstname: getCaseInsensitive(data, 'nameFirst'),
        lastname: getCaseInsensitive(data, 'nameLast'),
        phone: getCaseInsensitive(data, 'phoneNumber'),
        company: getCaseInsensitive(data, 'company'),
        address: getCaseInsensitive(data, 'address'),
        city: getCaseInsensitive(data, 'city'),
        state: getCaseInsensitive(data, 'state'),
        zip: getCaseInsensitive(data, 'zip'),
        lead_url: getCaseInsensitive(data, 'leadUrl'),
        building_file_url: getCaseInsensitive(data, 'actBuildingFileDownloadUrl'),
        online_designer_url: getCaseInsensitive(data, 'onlineDesignerBuildingUrl'),
        distributor_name: getCaseInsensitive(data, 'distributorName'),
        client_name: getCaseInsensitive(data, 'clientName'),
        details: getCaseInsensitive(data, 'details'),
        building_description: buildingDescriptionStr, // now formatted for multiline
        quote_responses: quoteResponsesStr, // stores multi-line text
      };

      Object.keys(contactProperties).forEach(
        (key) => contactProperties[key] === undefined && delete contactProperties[key]
      );

      if (!contactProperties.email) {
        return sendResponse({
          statusCode: 400,
          body: JSON.stringify({ error: 'EmailAddress is required in every object' }),
        });
      }

      const existingContact = await findContactByEmail(contactProperties.email);
      if (existingContact) {
        await hubspotClient.crm.contacts.basicApi.update(existingContact.id, {
          properties: contactProperties,
        });
      } else {
        await hubspotClient.crm.contacts.basicApi.create({ properties: contactProperties });
      }
    }

    return sendResponse({
      statusCode: 200,
      body: JSON.stringify({ message: 'Contact(s) created or updated successfully' }),
    });
  } catch (error) {
    console.error('Unexpected error:', error);
    return sendResponse({
      statusCode: 500,
      body: JSON.stringify({ error: 'Internal server error', details: error.message }),
    });
  }
};