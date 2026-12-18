import { AppService } from './app.service';

describe('AppService', () => {
  let service: AppService;

  beforeEach(() => {
    service = new AppService();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getHealth', () => {
    it('should return healthy API status', () => {
      const result = service.getHealth();

      expect(result.success).toBe(true);
      expect(result.message).toBe('Grandma OK API is running');
      expect(result.version).toBe('1.0.0');
    });

    it('should return a valid timestamp', () => {
      const result = service.getHealth();

      expect(new Date(result.timestamp).toISOString())
        .toBe(result.timestamp);
    });
  });
});