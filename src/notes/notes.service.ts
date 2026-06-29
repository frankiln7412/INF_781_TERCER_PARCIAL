import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Note } from './entities/note.entity';
import { CreateNoteDto } from './dto/create-note.dto';
import { UpdateNoteDto } from './dto/update-note.dto';

@Injectable()
export class NotesService {
  constructor(
    @InjectRepository(Note)
    private notesRepository: Repository<Note>,
  ) {}

  async create(createNoteDto: CreateNoteDto, ownerId: string): Promise<Note> {
    const note = this.notesRepository.create({
      ...createNoteDto,
      ownerId,
    });
    return this.notesRepository.save(note);
  }

  async findAll(ownerId: string): Promise<Note[]> {
    return this.notesRepository.find({ where: { ownerId } });
  }

  async findOne(id: string, ownerId: string): Promise<Note> {
    const note = await this.notesRepository.findOne({ where: { id, ownerId } });
    if (!note) {
      throw new NotFoundException('Note not found');
    }
    return note;
  }

  async update(id: string, updateNoteDto: UpdateNoteDto, ownerId: string): Promise<Note> {
    const note = await this.findOne(id, ownerId);
    Object.assign(note, updateNoteDto);
    return this.notesRepository.save(note);
  }

  async remove(id: string, ownerId: string): Promise<void> {
    const note = await this.findOne(id, ownerId);
    await this.notesRepository.remove(note);
  }
}
