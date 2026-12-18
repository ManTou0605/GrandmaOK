import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  let controller: AppController;

  const mockAppService = {
    getHealth: jest.fn(),
  };

  beforeEach(async () => {
    mockAppService.getHealth.mockReset();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        {
          provide: AppService,
          useValue: mockAppService,
        },
      ],
    }).compile();

    controller = module.get<AppController>(AppController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('getHealth', () => {
    it('should return health status from AppService', () => {
      const mockResult = {
        success: true,
        message: 'Grandma OK API is running',
        version: '1.0.0',
        timestamp: '2026-12-17T00:00:00.000Z',
      };

      mockAppService.getHealth.mockReturnValue(mockResult);

      const result = controller.getHealth();

      expect(mockAppService.getHealth).toHaveBeenCalledTimes(1);
      expect(result).toEqual(mockResult);
    });
  });
});