import { useMemo } from 'react'
import { buildRequestUrl, buildRequestHeaders, formEntries, requestContentType } from '../utils/request'
export function useCodeExamples({
  method,
  path,
  requestBody,
  paramValues,
  groupedParams,
  apiBaseUrl,
  multipartSchema,
  requestBodySchema,
  op,
  authToken,
  authentication,
  customHeaders,
}) {
  return useMemo(() => {
    if (!path || !method) {
      return { curl: '', java: '', go: '', nodejs: '', python: '' }
    }

    // Check if this is a multipart request
    const isMultipartRequest = !!op?.requestBody?.content?.['multipart/form-data']
    const exampleToken = authToken || (op?.security?.length && authentication ? '<your_token>' : '')
    const url = buildRequestUrl(apiBaseUrl, path, groupedParams, paramValues, exampleToken, authentication)

    // Build headers
    const requestHeaders = buildRequestHeaders(groupedParams, paramValues, exampleToken, requestContentType(op), authentication, customHeaders)

    // Build query params (handles nested params)
    const queryString = ''

    // Build multipart form data if applicable
    const multipartData = isMultipartRequest ? formEntries(multipartSchema, paramValues) : []

    // Generate curl command
    const shellQuote = value => `'${String(value).replace(/'/g, "'\\''")}'`
    const curlParts = [
      `curl -X ${method.toUpperCase()}`,
      shellQuote(url),
      ...Object.entries(requestHeaders).map(([key, value]) => `-H ${shellQuote(`${key}: ${value}`)}`),
      ...multipartData.map(item => `-F ${shellQuote(`${item.key}=${item.isFile ? '@/path/to/file' : item.value}`)}`),
    ]
    if (requestBodySchema && !['GET', 'HEAD'].includes(method.toUpperCase())) curlParts.push(`--data-raw ${shellQuote(requestBody)}`)
    const curl = curlParts.join(' \\\n  ')

    // Generate Java code
    let java
    if (isMultipartRequest && multipartData.length > 0) {
      java = `import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;

public class ApiRequest {
    public static void main(String[] args) throws Exception {
        HttpClient client = HttpClient.newHttpClient();
        String url = "${url}${queryString}";

        HttpRequest.BodyPublisher body = HttpRequest.BodyPublishers.ofString("");
${multipartData.map(item => {
  if (item.isFile) {
    return `        // File: ${item.key}`
  }
  return `        // Field: ${item.key} = ${item.value}`
}).join('\n')}
        // Note: For multipart/form-data in Java, consider using
        // Apache HttpClient or Spring RestTemplate for better support

        HttpRequest.Builder builder = HttpRequest.newBuilder()
            .uri(URI.create(url))
            .method("${method.toUpperCase()}", body);

${Object.entries(requestHeaders).map(([k, v]) => `        builder.header(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n')}

        HttpResponse<String> response = client.send(
            builder.build(),
            HttpResponse.BodyHandlers.ofString()
        );

        System.out.println(response.body());
    }
}`
    } else {
      java = `import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.HashMap;
import java.util.Map;

public class ApiRequest {
    public static void main(String[] args) throws Exception {
        HttpClient client = HttpClient.newHttpClient();
        String url = "${url}${queryString}";

        Map<String, String> headers = new HashMap<>();
        ${Object.entries(requestHeaders).map(([k, v]) => `headers.put(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n        ')}

        HttpRequest.Builder builder = HttpRequest.newBuilder()
            .uri(URI.create(url))
            .method("${method.toUpperCase()}", HttpRequest.BodyPublishers${requestBodySchema ? `.ofString(${JSON.stringify(requestBody)})` : '.noBody()'});

        headers.forEach(builder::header);

        HttpResponse<String> response = client.send(
            builder.build(),
            HttpResponse.BodyHandlers.ofString()
        );

        System.out.println(response.body());
    }
}`
    }

    // Generate Go code
    let goCode
    if (isMultipartRequest && multipartData.length > 0) {
      goCode = `package main

import (
    "bytes"
    "fmt"
    "io"
    "mime/multipart"
    "net/http"
    "os"
)

func main() {
    url := "${url}${queryString}"

    // Create multipart form
    body := &bytes.Buffer{}
    writer := multipart.NewWriter(body)

${multipartData.map(item => {
  if (item.isFile) {
    return `    // Add file: ${item.key}
    file, _ := os.Open("/path/to/${item.key}")
    defer file.Close()
    part, _ := writer.CreateFormFile("${item.key}", "filename")
    io.Copy(part, file)`
  }
  return `    writer.WriteField("${item.key}", "${item.value || 'value'}")`
}).join('\n')}

    writer.Close()

    client := &http.Client{}
    req, err := http.NewRequest("${method.toUpperCase()}", url, body)
    if err != nil {
        panic(err)
    }

${Object.entries(requestHeaders).map(([k, v]) => `    req.Header.Set(${JSON.stringify(k)}, ${JSON.stringify(v)})`).join('\n')}
    req.Header.Set("Content-Type", writer.FormDataContentType())

    resp, err := client.Do(req)
    if err != nil {
        panic(err)
    }
    defer resp.Body.Close()

    respBody, _ := io.ReadAll(resp.Body)
    fmt.Println(string(respBody))
}`
    } else {
      goCode = `package main

import (
${requestBodySchema ? '    "bytes"' : ''}
    "encoding/json"
    "fmt"
    "io"
    "net/http"
)

func main() {
    url := "${url}${queryString}"
${requestBodySchema ? `    payload := []byte(\`${requestBody}\`)` : ''}

    client := &http.Client{}
    ${requestBodySchema ? `req, err := http.NewRequest("${method.toUpperCase()}", url, bytes.NewBuffer(payload))` : `req, err := http.NewRequest("${method.toUpperCase()}", url, nil)`}
    if err != nil {
        panic(err)
    }

${Object.entries(requestHeaders).map(([k, v]) => `    req.Header.Set(${JSON.stringify(k)}, ${JSON.stringify(v)})`).join('\n')}

    resp, err := client.Do(req)
    if err != nil {
        panic(err)
    }
    defer resp.Body.Close()

    body, _ := io.ReadAll(resp.Body)
    var result map[string]interface{}
    json.Unmarshal(body, &result)
    fmt.Println(result)
}`
    }

    // Generate Python code
    let python
    if (isMultipartRequest && multipartData.length > 0) {
      python = `import requests

url = "${url}${queryString}"

headers = {
${Object.entries(requestHeaders).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}
}

files = {
${multipartData.filter(item => item.isFile).map(item => `    "${item.key}": open("/path/to/file", "rb")`).join(',\n')}
}
data = {
${multipartData.filter(item => !item.isFile).map(item => `    "${item.key}": "${item.value || ''}"`).join(',\n')}
}

response = requests.${method.toLowerCase()}(
    url,
    headers=headers,
    files=files,
    data=data
)

print(response.status_code)
print(response.json())`
    } else {
      python = `import json
import requests

url = "${url}${queryString}"

headers = {
${Object.entries(requestHeaders).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}
}
${requestBodySchema ? `
payload = json.loads(${JSON.stringify(requestBody)})
` : ''}
response = requests.${method.toLowerCase()}(
    url,
    headers=headers${requestBodySchema ? ',\n    json=payload' : ''}
)

print(response.status_code)
print(response.json())`
    }

    // Generate Node.js code
    let nodejs
    if (isMultipartRequest && multipartData.length > 0) {
      nodejs = `const FormData = require('form-data');
const fs = require('fs');
const fetch = require('node-fetch');

const url = "${url}${queryString}";

const formData = new FormData();
${multipartData.map(item => {
  if (item.isFile) {
    return `formData.append('${item.key}', fs.createReadStream('/path/to/file'));`
  }
  return `formData.append('${item.key}', '${item.value || ''}');`
}).join('\n')}

const options = {
  method: '${method.toUpperCase()}',
  headers: {
${Object.entries(requestHeaders).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}
  },
  body: formData
};

fetch(url, options)
  .then(res => res.json())
  .then(json => console.log(json))
  .catch(err => console.error('error:' + err));`
    } else {
      nodejs = `const fetch = require('node-fetch');

const url = "${url}${queryString}";
const options = {
  method: '${method.toUpperCase()}',
  headers: {
${Object.entries(requestHeaders).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}
  }${requestBodySchema ? `,
  body: ${JSON.stringify(requestBody)}` : ''}
};

fetch(url, options)
  .then(res => res.json())
  .then(json => console.log(json))
  .catch(err => console.error('error:' + err));`
    }

    return { curl, java, go: goCode, nodejs, python }
  }, [method, path, requestBody, paramValues, groupedParams, apiBaseUrl, multipartSchema, requestBodySchema, op, authToken, authentication, customHeaders])
}

export default useCodeExamples
