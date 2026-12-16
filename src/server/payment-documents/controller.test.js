import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  paymentDocumentsController,
  fileDownloadController,
  buildFinancialYearOptions,
  findSelectedOption
} from './controller.js'
import { fetchWithToken } from '../../server/auth/utils.js'
import { statusCodes } from '../common/constants/status-codes.js'

vi.mock('../../config/nunjucks/context/context.js')

vi.mock('../../server/auth/utils.js', () => ({
  fetchWithToken: vi.fn()
}))

describe('paymentDocumentsController', () => {
  let h, request, fetchWithTokenMockData

  beforeEach(() => {
    h = {
      view: vi.fn().mockReturnValue('rendered')
    }

    request = {
      method: 'get',
      app: {
        currentLang: 'en',
        translations: {
          'laps-home': 'Home',
          'payment-documen': 'Payment documents',
          download: 'Download',
          'view-(opens-in-': 'View (opens in new tab)',
          laNames: {
            'Powys County Council': 'Cyngor Sir Powys',
            'Gwynedd Council': 'Cyngor Gwynedd',
            'Cardiff Council': 'Cyngor Caerdydd',
            'Caerphilly County Borough Council':
              'Logo Cyngor Bwrdeistref Sirol Caerffili',
            'Pembrokeshire council': 'Cyngor Sir Benfro',
            'Swansea council': 'cyngor Abertawe'
          }
        }
      },
      auth: {
        credentials: {
          organisationName: 'MyOrg'
        }
      },
      logger: { info: vi.fn() },
      payload: {},
      yar: {
        flash: vi.fn(),
        set: vi.fn(),
        get: vi.fn()
      }
    }
    fetchWithTokenMockData = {
      currentFiscalYear: '2023-to-2024',
      '2023-to-2024': {
        EN: [
          {
            id: '1',
            documentName: 'Doc 1',
            fileName: 'doc1_en.pdf',
            creationDate: new Date().toLocaleDateString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric'
            }),
            language: 'EN',
            isLatest: true
          },
          {
            id: '2',
            documentName: 'Doc 2',
            fileName: 'doc2_en.pdf',
            creationDate: new Date().toLocaleDateString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric'
            }),
            language: 'EN',
            isLatest: true
          }
        ],
        CY: [
          {
            id: '1',
            documentName: 'Doc 1',
            fileName: 'doc1_cy.pdf',
            creationDate: new Date().toLocaleDateString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric'
            }),
            language: 'CY',
            isLatest: true
          },
          {
            id: '2',
            documentName: 'Doc 2',
            fileName: 'doc2_cy.pdf',
            creationDate: new Date().toLocaleDateString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric'
            }),
            language: 'CY',
            isLatest: true
          },
          {
            id: '3',
            documentName: 'Recalculated Notice of Assessment',
            fileName: 'file.pdf',
            creationDate: new Date().toLocaleDateString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric'
            }),
            language: 'CY',
            isLatest: true
          }
        ]
      }
    }

    // Mock fetchWithToken to return two documents
    fetchWithToken.mockResolvedValue(fetchWithTokenMockData)
  })

  it('does not render recently added tag for non latest document', async () => {
    fetchWithToken.mockResolvedValueOnce({
      latestFinancialYear: '2023-to-2024',
      currentFiscalYear: '2023-to-2024',
      '2023-to-2024': {
        EN: [
          {
            id: '1',
            documentName: 'Old Document',
            fileName: 'old.pdf',
            creationDate: '01 Jan 2025',
            language: 'EN',
            isLatest: false
          }
        ]
      }
    })

    request.yar.flash.mockReturnValue([])

    await paymentDocumentsController.handler(request, h)

    const viewArg = h.view.mock.calls[0][1]

    expect(viewArg.rows[0][1].html).not.toContain('recently-added-tag')
  })

  it('renders payment documents with correct rows', async () => {
    request.yar.flash.mockReturnValueOnce(['2024 to 2025']).mockReturnValue()
    request.yar.set = vi.fn()
    await paymentDocumentsController.handler(request, h)

    const viewArg = h.view.mock.calls[0][1]
    expect(viewArg.rows).toHaveLength(2)
    expect(viewArg.pageTitle).toBe('Payment documents')
  })

  it('stores document metadata in session for secure audit logging', async () => {
    request.yar.flash.mockReturnValueOnce(['2024 to 2025']).mockReturnValue()
    request.yar.set = vi.fn()

    await paymentDocumentsController.handler(request, h)

    expect(request.yar.set).toHaveBeenCalled()
  })

  it('caches metadata by document ID in session', async () => {
    request.yar.flash.mockReturnValueOnce(['2024 to 2025']).mockReturnValue()
    request.yar.set = vi.fn()

    await paymentDocumentsController.handler(request, h)

    const callArgs = request.yar.set.mock.calls[0]
    const metadata = callArgs[1]

    expect(metadata['1']).toBeDefined()
    expect(metadata['2']).toBeDefined()
    expect(Object.keys(metadata)).toEqual(['1', '2'])
  })

  it('applies bold-row class only to documents within the last 30 days', async () => {
    request.yar.flash.mockReturnValue([])
    await paymentDocumentsController.handler(request, h)

    const viewArg = h.view.mock.calls[0][1]
    const [recentRow1, recentRow2] = viewArg.rows

    expect(recentRow1[1].html).toContain('govuk-tag')
    expect(recentRow2[1].html).toContain('govuk-tag')
  })

  it('handles missing docs for year/lang gracefully', async () => {
    fetchWithToken.mockResolvedValue({
      currentFiscalYear: '2023-to-2024',
      '2023-to-2024': { EN: [] }
    })
    request.method = 'get'
    request.app.currentLang = 'es'
    request.yar.flash.mockReturnValue([])

    await paymentDocumentsController.handler(request, h)

    const viewArg = h.view.mock.calls[0][1]
    expect(viewArg.rows).toEqual([])
  })

  it('returns empty array if documentApiData is null', () => {
    const result = buildFinancialYearOptions(null, {}, '2023-to-2024')
    expect(result).toEqual([])
  })

  it('returns empty array if documentApiData is not an object', () => {
    const result = buildFinancialYearOptions(
      'not-an-object',
      {},
      '2023-to-2024'
    )
    expect(result).toEqual([])
  })

  it('translates Recalculated Notice of Assessment to Welsh', async () => {
    request.app.currentLang = 'cy'
    request.auth.credentials.organisationName = 'Powys County Council'

    request.app.translations.laNames = {
      'Powys County Council': 'Cyngor Sir Powys'
    }

    request.app.translations['recalculated-notice-of-assessment'] =
      'Hysbysiad Ailgyfrifo Asesiad'

    request.yar.flash.mockReturnValue([])

    await paymentDocumentsController.handler(request, h)

    const viewArg = h.view.mock.calls[0][1]
    const docNames = viewArg.rows.map((r) => r[1].html)

    expect(docNames[2]).toContain('Hysbysiad Ailgyfrifo Asesiad')
  })

  describe.each`
    councilLocation | givenOrganisationName     | currentLang | ExpectedfileLanguage | expectedFile1Name | expectedFile2Name
    ${'Non Welsh'}  | ${'Manchester LA'}        | ${'cy'}     | ${'English'}         | ${'doc1_en.pdf'}  | ${'doc2_en.pdf'}
    ${'Non Welsh'}  | ${'Manchester LA'}        | ${'en'}     | ${'English'}         | ${'doc1_en.pdf'}  | ${'doc2_en.pdf'}
    ${'Welsh'}      | ${'Powys County Council'} | ${'cy'}     | ${'Welsh'}           | ${'doc1_cy.pdf'}  | ${'doc2_cy.pdf'}
    ${'Welsh'}      | ${'Some other Council'}   | ${'cy'}     | ${'English'}         | ${'doc1_en.pdf'}  | ${'doc2_en.pdf'}
    ${'Welsh'}      | ${'Powys County Council'} | ${'en'}     | ${'English'}         | ${'doc1_en.pdf'}  | ${'doc2_en.pdf'}
  `(
    'given a $councilLocation council and selected language is $currentLang',
    ({
      givenOrganisationName,
      currentLang,
      ExpectedfileLanguage,
      expectedFile1Name,
      expectedFile2Name
    }) => {
      let updatedRequest = request
      beforeEach(() => {
        updatedRequest = {
          ...request,
          app: {
            ...request.app,
            currentLang
          },
          auth: {
            credentials: {
              organisationName: givenOrganisationName
            }
          }
        }
      })
      it(`should return file in ${ExpectedfileLanguage} language`, async () => {
        request.yar.flash
          .mockReturnValueOnce(['2024 to 2025'])
          .mockReturnValue()

        await paymentDocumentsController.handler(updatedRequest, h)

        const viewArg = h.view.mock.calls[0][1]
        const doc1Html = viewArg.rows[0][2].html
        const doc2Html = viewArg.rows[1][2].html

        expect(doc1Html).toContain(expectedFile1Name)
        expect(doc2Html).toContain(expectedFile2Name)
      })
    }
  )

  describe('when translations.laNames is undefined and currentLang is EN', () => {
    let updatedRequest
    beforeEach(() => {
      updatedRequest = {
        method: 'get',
        app: {
          currentLang: 'en',
          translations: {
            'laps-home': 'Home',
            'payment-documen': 'Payment documents',
            download: 'Download',
            'view-(opens-in-': 'View (opens in new tab)'
          }
        },
        auth: {
          credentials: {
            organisationName: 'MyOrg'
          }
        },
        logger: { info: vi.fn() },
        payload: {},
        yar: {
          flash: vi.fn(),
          set: vi.fn(),
          get: vi.fn()
        }
      }
    })
    it('should return file in english language', async () => {
      updatedRequest.yar.flash
        .mockReturnValueOnce(['2024 to 2025'])
        .mockReturnValue()

      await paymentDocumentsController.handler(updatedRequest, h)

      const viewArg = h.view.mock.calls[0][1]
      const doc1Html = viewArg.rows[0][2].html
      const doc2Html = viewArg.rows[1][2].html

      expect(doc1Html).toContain('doc1_en.pdf')
      expect(doc2Html).toContain('doc2_en.pdf')
    })

    describe('and when selectedYear file is not present', () => {
      it('should return no file', async () => {
        fetchWithToken.mockResolvedValueOnce({
          currentFiscalYear: 'Some year'
        })
        request.yar.flash.mockReturnValueOnce(['Some year']).mockReturnValue()

        await paymentDocumentsController.handler(request, h)

        const viewArg = h.view.mock.calls[0][1]

        expect(viewArg.rows).toHaveLength(0)
      })
    })
  })
})

describe('fileDownloadController', () => {
  let request
  let h

  beforeEach(() => {
    request = {
      logger: {
        info: vi.fn(),
        error: vi.fn()
      },
      params: { fileId: '123' },
      query: { docName: 'test.pdf' },
      auth: {
        credentials: {
          organisationName: 'TestOrg'
        }
      },
      yar: {
        get: vi.fn().mockReturnValue({})
      }
    }

    const responseMock = {
      header: vi.fn().mockReturnThis(),
      code: vi.fn().mockReturnThis()
    }

    h = {
      redirect: vi.fn(() => responseMock),
      response: vi.fn(() => responseMock)
    }
  })

  it('passes quarter when available', async () => {
    const buffer = Buffer.from('PDF data')

    request.yar.get.mockReturnValue({
      123: {
        quarter: 'Q1'
      }
    })

    fetchWithToken.mockResolvedValue(buffer)

    await fileDownloadController.handler(request, h)

    expect(fetchWithToken).toHaveBeenCalledWith(
      request,
      '/document/123?quarter=Q1'
    )
  })

  it('returns 404 if API returns non-buffer response', async () => {
    fetchWithToken.mockResolvedValue({ url: 'https://example.com/file.pdf' })

    await fileDownloadController.handler(request, h)

    expect(h.response).toHaveBeenCalledWith('File not found')
    const responseMock = h.response.mock.results[0].value
    expect(responseMock.code).toHaveBeenCalledWith(statusCodes.notFound)
  })

  it('returns PDF buffer if API returns a buffer', async () => {
    const buffer = Buffer.from('PDF data')
    request.yar.get.mockReturnValue({
      123: { approved: true }
    })
    fetchWithToken.mockResolvedValue(buffer)

    await fileDownloadController.handler(request, h)

    const responseMock = h.response.mock.results[0].value
    expect(h.response).toHaveBeenCalledWith(buffer)
    expect(responseMock.header).toHaveBeenCalledWith(
      'Content-Type',
      'application/pdf'
    )
    expect(responseMock.header).toHaveBeenCalledWith(
      'Content-Disposition',
      'inline; filename="test.pdf"'
    )
  })

  it('returns 404 if file not found', async () => {
    fetchWithToken.mockResolvedValue(null)

    await fileDownloadController.handler(request, h)

    const responseMock = h.response.mock.results[0].value
    expect(responseMock.code).toHaveBeenCalledWith(statusCodes.notFound)
  })

  it('retrieves document metadata from session cache', async () => {
    const buffer = Buffer.from('PDF data')
    const documentMetadata = {
      123: {
        documentType: 'grant',
        language: 'EN',
        fileName: 'test.pdf'
      }
    }
    request.yar.get.mockReturnValue(documentMetadata)
    fetchWithToken.mockResolvedValue(buffer)

    await fileDownloadController.handler(request, h)

    expect(request.yar.get).toHaveBeenCalledWith('documentMetadata')
    expect(fetchWithToken).toHaveBeenCalledWith(
      request,
      '/document/123?documentType=grant&language=EN'
    )
  })

  it('forbids downloading a file when it is missing from session metadata', async () => {
    const buffer = Buffer.from('PDF data')
    request.yar.get.mockReturnValue(null)
    fetchWithToken.mockResolvedValue(buffer)

    await fileDownloadController.handler(request, h)

    expect(request.yar.get).toHaveBeenCalledWith('documentMetadata')
    expect(fetchWithToken).toHaveBeenCalledWith(request, '/document/123')
    const responseMock = h.response.mock.results[0].value
    expect(h.response).toHaveBeenCalledWith('Forbidden')
    expect(responseMock.code).toHaveBeenCalledWith(statusCodes.forbidden)
  })

  it('only passes metadata from session, not from URL', async () => {
    const buffer = Buffer.from('PDF data')
    // Attacker tries to add fake metadata via URL
    request.query = {
      docName: 'test.pdf',
      documentType: 'malicious',
      language: 'FAKE'
    }
    const documentMetadata = {
      123: {
        documentType: 'grant',
        language: 'EN',
        fileName: 'test.pdf'
      }
    }
    request.yar.get.mockReturnValue(documentMetadata)
    fetchWithToken.mockResolvedValue(buffer)

    await fileDownloadController.handler(request, h)

    // Should use metadata from session, not malicious URL params
    expect(fetchWithToken).toHaveBeenCalledWith(
      request,
      '/document/123?documentType=grant&language=EN'
    )
  })
})

describe('findSelectedOption', () => {
  const request = {
    yar: {
      flash: vi.fn().mockReturnValue(['2022 to 2023'])
    },
    payload: {
      sort: '2021 to 2022'
    }
  }

  it('should return flash value when not post and flash exists', () => {
    const result = findSelectedOption(false, request, {
      currentFiscalYear: '2023 to 2024',
      latestFinancialYear: '2024 to 2025'
    })
    expect(result).toBe('2022 to 2023')
  })

  it('should return request payload when its a post request', () => {
    const result = findSelectedOption(true, request, {
      currentFiscalYear: '2023 to 2024'
    })
    expect(result).toBe('2021 to 2022')
  })

  it('should return current fiscal year when not post and no flash', () => {
    request.yar.flash.mockReturnValueOnce([])
    const result = findSelectedOption(false, request, {
      currentFiscalYear: '2023 to 2024',
      latestFinancialYear: '2024 to 2025'
    })
    expect(result).toBe('2024 to 2025')
  })
})
