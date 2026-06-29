import { Injectable, UnauthorizedException, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { User } from '../users/entities/user.entity';
import { RefreshToken } from './entities/refresh-token.entity';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private userRepository: Repository<User>,
    @InjectRepository(RefreshToken)
    private refreshTokenRepository: Repository<RefreshToken>,
    private jwtService: JwtService,
  ) {}

  async register(registerDto: RegisterDto, userAgent: string) {
    const existingUser = await this.userRepository.findOne({ where: { email: registerDto.email } });
    if (existingUser) {
      throw new BadRequestException('Email already in use');
    }

    const hashedPassword = await argon2.hash(registerDto.password);
    const user = this.userRepository.create({
      email: registerDto.email,
      password: hashedPassword,
    });
    await this.userRepository.save(user);

    return this.generateTokens(user, userAgent);
  }

  async login(loginDto: LoginDto, userAgent: string) {
    const user = await this.userRepository.findOne({ where: { email: loginDto.email } });
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const isPasswordValid = await argon2.verify(user.password, loginDto.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return this.generateTokens(user, userAgent);
  }

  async refresh(oldRefreshTokenStr: string, userAgent: string) {
    try {
      const payload = this.jwtService.verify(oldRefreshTokenStr, {
        secret: process.env.JWT_REFRESH_SECRET || 'super-secret-refresh-key',
      });

      const tokenRecord = await this.refreshTokenRepository.findOne({ where: { id: payload.jti } });

      if (!tokenRecord) {
        throw new UnauthorizedException('Refresh token not found');
      }

      if (tokenRecord.revoked) {
        // Reuse detection! Revoke all sessions for this user.
        await this.refreshTokenRepository.update({ userId: tokenRecord.userId }, { revoked: true });
        throw new UnauthorizedException('Refresh token reuse detected. All sessions revoked.');
      }

      const isValidHash = await argon2.verify(tokenRecord.hashedToken, oldRefreshTokenStr);
      if (!isValidHash) {
        throw new UnauthorizedException('Invalid refresh token');
      }

      if (tokenRecord.expiresAt < new Date()) {
        throw new UnauthorizedException('Refresh token expired');
      }

      // Mark old as revoked
      tokenRecord.revoked = true;
      await this.refreshTokenRepository.save(tokenRecord);

      const user = await this.userRepository.findOne({ where: { id: tokenRecord.userId } });
      if (!user) throw new UnauthorizedException('User not found');

      return this.generateTokens(user, userAgent);
    } catch (e) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
  }

  async logout(refreshTokenStr: string) {
    if (!refreshTokenStr) return;
    try {
      const payload = this.jwtService.verify(refreshTokenStr, {
        secret: process.env.JWT_REFRESH_SECRET || 'super-secret-refresh-key',
      });
      const tokenRecord = await this.refreshTokenRepository.findOne({ where: { id: payload.jti } });
      if (tokenRecord) {
        tokenRecord.revoked = true;
        await this.refreshTokenRepository.save(tokenRecord);
      }
    } catch (e) {
      // Ignore invalid token on logout
    }
  }

  async getSessions(userId: string) {
    return this.refreshTokenRepository.find({
      where: { userId, revoked: false },
      select: { id: true, userAgent: true, createdAt: true, expiresAt: true },
    });
  }

  async revokeAll(userId: string) {
    await this.refreshTokenRepository.update({ userId }, { revoked: true });
  }

  private async generateTokens(user: User, userAgent: string) {
    const accessTokenPayload = { sub: user.id, email: user.email };
    const accessToken = this.jwtService.sign(accessTokenPayload, {
      secret: process.env.JWT_ACCESS_SECRET || 'super-secret-access-key',
      expiresIn: '15m',
    });

    // Generar UUID manualmente para usarlo como jti ANTES de insertar en BD
    const { randomUUID } = await import('crypto');
    const tokenId = randomUUID();

    const refreshTokenPayload = { sub: user.id, jti: tokenId };
    const refreshToken = this.jwtService.sign(refreshTokenPayload, {
      secret: process.env.JWT_REFRESH_SECRET || 'super-secret-refresh-key',
      expiresIn: '7d',
    });

    // Hashear el refresh token completo antes de guardarlo
    const hashedToken = await argon2.hash(refreshToken);

    // Un solo INSERT con todos los campos ya listos
    const refreshTokenRecord = this.refreshTokenRepository.create({
      id: tokenId,
      userId: user.id,
      hashedToken,
      userAgent,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });
    await this.refreshTokenRepository.save(refreshTokenRecord);

    return { accessToken, refreshToken };
  }
}
