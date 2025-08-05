/* eslint-disable no-restricted-syntax */
// This file handles parsing 'reqline' statements and making HTTP requests.

// We need axios to make HTTP calls to other servers.
const axios = require('axios');

function parseReqline(reqlineString) {
  const parsedInfo = {
    method: '', // Like 'GET' or 'POST'
    baseUrl: '', // The main part of the URL
    headers: {}, // Any custom headers
    query: {}, // Query parameters for the URL
    body: {}, // The request body for POST requests
    full_url: '', // The complete URL with query parameters
  };

  const sections = reqlineString.split(' | ');
  if (sections.length < 2) {
    return {
      error: true,
      message: 'Invalid reqline format. Missing required sections or incorrect delimiter spacing.',
    };
  }

  let httpSection = '';
  let urlSection = '';
  const otherSections = [];

  for (const currentSection of sections) {
    if (currentSection.startsWith('HTTP ')) {
      httpSection = currentSection;
    } else if (currentSection.startsWith('URL ')) {
      urlSection = currentSection;
    } else {
      otherSections.push(currentSection);
    }
  }

  if (!httpSection) {
    return { error: true, message: 'Missing required HTTP keyword' };
  }

  const httpParts = httpSection.split(' ');
  if (httpParts[0] !== 'HTTP') {
    return { error: true, message: 'Keywords must be uppercase' };
  }

  if (httpParts.length !== 2) {
    return { error: true, message: 'Invalid spacing around HTTP keyword or method' };
  }

  const httpMethod = httpParts[1];
  // Check if the method is either 'GET' or 'POST'.
  if (httpMethod !== 'GET' && httpMethod !== 'POST') {
    return { error: true, message: 'Invalid HTTP method. Only GET and POST are supported' };
  }

  if (httpMethod !== httpMethod.toUpperCase()) {
    return { error: true, message: 'HTTP method must be uppercase' };
  }

  parsedInfo.method = httpMethod;

  if (!urlSection) {
    return { error: true, message: 'Missing required URL keyword' };
  }

  const firstSpaceInUrl = urlSection.indexOf(' ');
  if (firstSpaceInUrl === -1 || urlSection.substring(0, firstSpaceInUrl) !== 'URL') {
    return { error: true, message: 'Invalid spacing around URL keyword' };
  }

  if (urlSection.substring(firstSpaceInUrl + 1).startsWith(' ')) {
    return {
      error: true,
      message: 'Multiple spaces found where single space expected after URL keyword',
    };
  }

  parsedInfo.baseUrl = urlSection.substring(firstSpaceInUrl + 1);

  if (!parsedInfo.baseUrl) {
    return { error: true, message: 'Missing URL value' };
  }

  // Now, parse the other sections (HEADERS, QUERY, BODY) if they exist.
  for (const optionalSection of otherSections) {
    const keywordEndPosition = optionalSection.indexOf(' ');
    if (keywordEndPosition === -1) {
      return {
        error: true,
        message: `Missing space after keyword in section: "${optionalSection}"`,
      };
    }

    // Get the keyword itself.
    const keywordText = optionalSection.substring(0, keywordEndPosition);
    // Get the string that should be a JSON object.
    const jsonValueString = optionalSection.substring(keywordEndPosition + 1);

    // Check for multiple spaces after the keyword.
    if (jsonValueString.startsWith(' ')) {
      return {
        error: true,
        message: `Multiple spaces found where single space expected after ${keywordText} keyword`,
      };
    }

    // Ensure the keyword is uppercase.
    if (keywordText !== keywordText.toUpperCase()) {
      return { error: true, message: 'Keywords must be uppercase' };
    }

    let parsedJsonData;
    try {
      // Try to parse the JSON string. This can fail if the JSON is malformed.
      parsedJsonData = JSON.parse(jsonValueString);
    } catch (e) {
      // If parsing fails, return a specific error.
      return { error: true, message: `Invalid JSON format in ${keywordText} section` };
    }

    // Assign the parsed JSON data to the correct property in our result object.
    switch (keywordText) {
      case 'HEADERS':
        parsedInfo.headers = parsedJsonData;
        break;
      case 'QUERY':
        parsedInfo.query = parsedJsonData;
        break;
      case 'BODY':
        parsedInfo.body = parsedJsonData;
        break;
      default:
        return { error: true, message: `Unknown keyword: ${keywordText}` };
    }
  }

  let finalQueryString = '';
  const queryParameterKeys = Object.keys(parsedInfo.query);

  if (queryParameterKeys.length > 0) {
    finalQueryString = '?';
    for (let i = 0; i < queryParameterKeys.length; i++) {
      const key = queryParameterKeys[i];
      finalQueryString += `${encodeURIComponent(key)}=${encodeURIComponent(parsedInfo.query[key])}`;
      if (i < queryParameterKeys.length - 1) {
        finalQueryString += '&';
      }
    }
  }
  parsedInfo.full_url = `${parsedInfo.baseUrl}${finalQueryString}`;

  return parsedInfo;
}

async function handler(requestComponents) {
  const { body: incomingRequestBody } = requestComponents;
  const reqlineStatement = incomingRequestBody.reqline;

  if (typeof reqlineStatement !== 'string' || !reqlineStatement.trim()) {
    return {
      status: 400, // Bad Request
      data: {
        error: true,
        message: "Request body must contain a non-empty 'reqline' string.",
      },
    };
  }

  const parsedRequestDetails = parseReqline(reqlineStatement);

  if (parsedRequestDetails.error) {
    return {
      status: 400, // Bad Request
      data: parsedRequestDetails,
    };
  }

  const requestStartTime = Date.now();
  let finalHttpStatus = 0;
  let finalResponseData = {};
  let totalDuration = 0;

  try {
    // Set up the configuration for the axios request.
    const axiosRequestConfig = {
      method: parsedRequestDetails.method,
      url: parsedRequestDetails.full_url,
      headers: parsedRequestDetails.headers,
      data: parsedRequestDetails.method === 'POST' ? parsedRequestDetails.body : undefined,
      validateStatus: () => true,
    };

    const axiosResponse = await axios(axiosRequestConfig);

    const requestStopTime = Date.now();
    totalDuration = requestStopTime - requestStartTime;

    finalHttpStatus = axiosResponse.status;
    finalResponseData = axiosResponse.data;

    return {
      status: 200, // OK
      data: {
        request: {
          query: parsedRequestDetails.query,
          body: parsedRequestDetails.body,
          headers: parsedRequestDetails.headers,
          full_url: parsedRequestDetails.full_url,
        },
        response: {
          http_status: finalHttpStatus,
          duration: totalDuration,
          request_start_timestamp: requestStartTime,
          request_stop_timestamp: requestStopTime,
          response_data: finalResponseData,
        },
      },
    };
  } catch (error) {
    const requestStopTime = Date.now();
    totalDuration = requestStopTime - requestStartTime;

    return {
      status: 200,
      data: {
        request: {
          query: parsedRequestDetails.query,
          body: parsedRequestDetails.body,
          headers: parsedRequestDetails.headers,
          full_url: parsedRequestDetails.full_url,
        },
        response: {
          http_status: error.response ? error.response.status : 500,
          duration: totalDuration,
          request_start_timestamp: requestStartTime,
          request_stop_timestamp: requestStopTime,
          response_data: {
            error: true,
            message: error.message,
            details: error.response
              ? error.response.data
              : 'No specific response data from external server',
          },
        },
      },
    };
  }
}

module.exports = {
  method: 'post',
  path: '/',
  handler,
};
